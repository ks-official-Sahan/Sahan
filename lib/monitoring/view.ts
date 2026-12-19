import "server-only";

import { repos } from "@/lib/data";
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
