import "server-only";

import { cacheLife, cacheTag, revalidateTag } from "next/cache";

import { DEFAULT_REVALIDATE_SECONDS } from "@/lib/cache/cached";
import { getEnv } from "@/lib/env";
import { getKv } from "@/lib/cache/redis";
import { log } from "@/lib/log";
import { DEFAULT_SITE_URLS, siteUrlCandidates } from "@/lib/site/active-url";
import { recordPageOrigin, recordedPageOrigin } from "@/lib/site/page-origin";
import { activeUrlResolver } from "@/lib/site/resolver";

// Absolute links in emails and copy buttons use the first of the site's
// domains that answers /api/health right now (lib/site/active-url.ts):
// SITE_URLS in order, then SITE_URL, then the site's own domains
// (DEFAULT_SITE_URLS). One probe per instance per five minutes at most,
// shared through Redis. Pages use siteUrl(), whose answer is kept for a day
// and purged by the monitors job when the active domain changes; links a
// person or a service follows right away use liveSiteUrl().

const resolver = () => activeUrlResolver(siteOrigins());

/** Every configured site origin, in order: for allow-lists that are fixed at start-up. */
export function siteOrigins(): string[] {
  const env = getEnv();
  return siteUrlCandidates({ SITE_URLS: env.SITE_URLS, SITE_URL: env.SITE_URL }, DEFAULT_SITE_URLS);
}

/** Cache tag of the resolved origin; refreshSiteUrl() purges it. */
export const SITE_URL_TAG = "site-url";

// The resolution runs inside a "use cache" scope: the root metadata is
// prerendered at build time, and Cache Components only allow the probe's
// network calls and clock reads inside one. The build therefore probes the
// domains too, and the prerendered canonicals use whichever answered. Every
// public page reads this, so its life is the longest any of them can have:
// keep it as long as DEFAULT_REVALIDATE_SECONDS. `candidates` is the key, so a changed SITE_URLS
// list never reuses an answer for the old one.
async function activeOrigin(candidates: string): Promise<string> {
  "use cache";
  cacheTag(SITE_URL_TAG);
  cacheLife({ stale: 300, revalidate: DEFAULT_REVALIDATE_SECONDS, expire: DEFAULT_REVALIDATE_SECONDS * 2 });
  // The recorded origin first: an instance's own memory of the last probe can be older than the purge.
  return (await recordedPageOrigin(getKv(), candidates.split(" "))) ?? resolver().resolve();
}

/** The active site origin for pages, without a trailing slash. Follows a change of domain within one monitors job. */
export function siteUrl(): Promise<string> {
  return activeOrigin(siteOrigins().join(" "));
}

/** The origin that answers now (at most five minutes old). Request time only: it is not cached for a prerender. */
export function liveSiteUrl(): Promise<string> {
  return resolver().resolve();
}

/** An absolute link for an email, a copy button or an outside service. */
export async function absoluteUrl(path: string): Promise<string> {
  return `${await liveSiteUrl()}${path.startsWith("/") ? path : `/${path}`}`;
}

/**
 * Probes the domains and, when pages use another one than the active domain,
 * rebuilds them with it. Called by the monitors job. Never throws.
 */
export async function refreshSiteUrl(): Promise<void> {
  try {
    const changed = await recordPageOrigin(getKv(), siteOrigins(), () => resolver().refresh());
    if (!changed) return;
    log.info("site domain changed: pages rebuild", { active: changed });
    revalidateTag(SITE_URL_TAG, "max");
  } catch (error) {
    log.warn("site domain check failed", { error: error instanceof Error ? error.message : String(error) });
  }
}
