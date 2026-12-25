import "server-only";

import { cached } from "@/lib/cache/cached";
import { repos } from "@/lib/data";
import { framingAllowed } from "@/lib/monitoring/frame-policy";
import { runHttpCheck } from "@/lib/monitoring/runners";
import { siteOrigins } from "@/lib/site-url";
import type { IncidentRow, ProductWithMonitors } from "@/lib/data/monitoring";

/** The Products with their Monitors and stats, for the list page. One repo call: no per-row queries. */
export function listProductsWithStats(now: Date): Promise<ProductWithMonitors[]> {
  return repos.monitors.listProducts(now);
}

/** One Product with its Monitors and stats, for its detail page. */
export function getProductWithStats(id: string, now: Date): Promise<ProductWithMonitors | null> {
  return repos.monitors.getProduct(id, now);
}

/** Ongoing Incidents first, then the most recently resolved; across every Product or for one. */
export function listRecentIncidents(take: number, productId?: string): Promise<IncidentRow[]> {
  return repos.monitors.listIncidents({ productId, take });
}

/**
 * Whether `url` lets the admin frame it, kept in Redis per URL for a few minutes, read through the
 * HTTP check's SSRF-guarded fetch. Unknown (down, timed out, odd status) is
 * true: the browser then tries, and the page's "Open site" link still works.
 */
export const previewFrameable = cached(
  async (url: string): Promise<boolean> => {
    const result = await runHttpCheck({ url });
    return result.headers ? framingAllowed(result.headers, siteOrigins()) : true;
  },
  ["monitoring", "frameable"],
  { tags: [], revalidate: 3600, live: true }
);
