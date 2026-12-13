import "server-only";

import { cacheLife, cacheTag, revalidateTag } from "next/cache";

import { getEnv } from "@/lib/env";
import { DEFAULT_SITE_URLS, siteUrlCandidates, type ActiveUrlStatus } from "@/lib/site/active-url";
import { activeUrlResolver } from "@/lib/site/resolver";

// Absolute links in emails and copy buttons use the first of the site's
// domains that answers /api/health right now (lib/site/active-url.ts):
// SITE_URLS in order, then SITE_URL, then the site's own domains
// (DEFAULT_SITE_URLS). One probe per instance per five minutes at most,
// shared through Redis.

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
// domains too, and the prerendered canonicals use whichever answered. The
// 5 minute life matches the probe's own TTL; an expire over 5 minutes keeps
// it in the static shell. `candidates` is the key, so a changed SITE_URLS
// list never reuses an answer for the old one.
async function activeOrigin(candidates: string): Promise<string> {
  "use cache";
  cacheTag(SITE_URL_TAG);
  cacheLife({ stale: 300, revalidate: 300, expire: 86_400 });
  void candidates;
  return resolver().resolve();
}

/** The active site origin, without a trailing slash. */
export function siteUrl(): Promise<string> {
  return activeOrigin(siteOrigins().join(" "));
}

export async function absoluteUrl(path: string): Promise<string> {
  return `${await siteUrl()}${path.startsWith("/") ? path : `/${path}`}`;
}

/** Probes now, for the settings screen: which domain is active and which answered. */
export async function checkSiteUrls(): Promise<ActiveUrlStatus> {
  const status = await resolver().refresh();
  revalidateTag(SITE_URL_TAG, "max");
  return status;
}
