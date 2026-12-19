import "server-only";

import { repos } from "@/lib/data";
import type { ProductWithMonitors } from "@/lib/data/monitoring";

/** The Products with their Monitors and stats, for the list page. One repo call: no per-row queries. */
export function listProductsWithStats(now: Date): Promise<ProductWithMonitors[]> {
  return repos.monitors.listProducts(now);
}
