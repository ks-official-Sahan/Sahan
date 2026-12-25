import { MemoryKv, type Kv } from "@/lib/cache/memory";

// An in-memory gate in front of the page-view beacon. Recording one view costs
// 12 to 15 Redis commands and the shared per-visitor limit is itself in Redis,
// so a flood could use up the monthly command quota that sign-in limits and
// caching also need. Nothing here leaves this instance's memory.

/** Beacons one address may send to this instance per minute. */
export const VIEWS_PER_ADDRESS_PER_MINUTE = 30;
/**
 * Beacons this instance accepts per day, whatever the address: the ceiling
 * for a flood spread over many addresses.
 * shortcut: per instance, not global; move it to a WAF rule if real traffic nears it.
 */
export const VIEWS_PER_INSTANCE_PER_DAY = 2_000;

const TOTAL_KEY = "total";

export function createViewGate(store: Kv = new MemoryKv()) {
  return async (address: string | null): Promise<boolean> => {
    // The total first: once it is reached, no new address takes up memory.
    if (((await store.get<number>(TOTAL_KEY)) ?? 0) >= VIEWS_PER_INSTANCE_PER_DAY) return false;
    if ((await store.incr(`ip:${address ?? "unknown"}`, 60)) > VIEWS_PER_ADDRESS_PER_MINUTE) return false;
    await store.incr(TOTAL_KEY, 86_400);
    return true;
  };
}
