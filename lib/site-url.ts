import "server-only";

import { cacheLife, cacheTag, revalidateTag } from "next/cache";

import { DEFAULT_REVALIDATE_SECONDS } from "@/lib/cache/cached";
import { getEnv } from "@/lib/env";
import { DEFAULT_SITE_URLS, siteUrlCandidates, type ActiveUrlStatus } from "@/lib/site/active-url";
import { activeUrlResolver } from "@/lib/site/resolver";

// Absolute links in emails and copy buttons use the first of the site's
// domains that answers /api/health right now (lib/site/active-url.ts):
// SITE_URLS in order, then SITE_URL, then the site's own domains
// (DEFAULT_SITE_URLS). One probe per instance per five minutes at most,
// shared through Redis. Pages use siteUrl(), whose answer is kept for hours;
// links a person or a service follows right away use liveSiteUrl().

const resolver = () => activeUrlResolver(siteOrigins());

/** Every configured site origin, in order: for allow-lists that are fixed at start-up. */
export function siteOrigins(): string[] {
  const env = getEnv();
  return siteUrlCandidates({ SITE_URLS: env.SITE_URLS, SITE_URL: env.SITE_URL }, DEFAULT_SITE_URLS);
}

/** Cache tag of the resolved origin; checkSiteUrls() purges it. */
const SITE_URL_TAG = "site-url";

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
  cacheLife({ stale: 300, revalidate: DEFAULT_REVALIDATE_SECONDS, expire: 86_400 });
  void candidates;
  return resolver().resolve();
}

/** The active site origin for pages, without a trailing slash. Up to DEFAULT_REVALIDATE_SECONDS old. */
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

/** Probes now, for the settings screen: which domain is active and which answered. */
export async function checkSiteUrls(): Promise<ActiveUrlStatus> {
  const status = await resolver().refresh();
  revalidateTag(SITE_URL_TAG, "max");
  return status;
}
