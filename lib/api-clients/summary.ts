import type { ApiUsageCounts, ApiUsageDay } from "@/lib/data/api-clients";
import { usageBars } from "@/lib/api-clients/usage-chart";

const zero = (): ApiUsageCounts => ({ ok: 0, limited: 0, failed: 0 });

export const requestTotal = (counts: ApiUsageCounts) => counts.ok + counts.limited + counts.failed;

export function addCounts(rows: readonly ApiUsageCounts[]): ApiUsageCounts {
  return rows.reduce((all, row) => ({ ok: all.ok + row.ok, limited: all.limited + row.limited, failed: all.failed + row.failed }), zero());
}

export interface ClientUsage {
  counts: ApiUsageCounts;
  /** Requests per UTC day, oldest first, one entry per day of the window. */
  trend: number[];
}

/** One client's window: its totals and a per-day trend for its card. */
export function clientUsage(days: readonly ApiUsageDay[], sinceMs: number, windowDays: number): ClientUsage {
  return { counts: addCounts(days), trend: usageBars([...days], sinceMs, windowDays).map(requestTotal) };
}

export interface FleetUsage {
  clients: number;
  counts: ApiUsageCounts;
  /** Clients that sent at least one request in the window. */
  active: number;
  lastUsedAt: Date | null;
}

/** Every client together, for the dashboard's figure strip. */
export function fleetUsage(clients: readonly { id: string; lastUsedAt: Date | null }[], usage: ReadonlyMap<string, readonly ApiUsageDay[]>): FleetUsage {
  const counts = addCounts(clients.map((client) => addCounts(usage.get(client.id) ?? [])));
  const active = clients.filter((client) => requestTotal(addCounts(usage.get(client.id) ?? [])) > 0).length;
  const lastUsedAt = clients.reduce<Date | null>((latest, client) => (client.lastUsedAt && (!latest || client.lastUsedAt > latest) ? client.lastUsedAt : latest), null);
  return { clients: clients.length, counts, active, lastUsedAt };
}
