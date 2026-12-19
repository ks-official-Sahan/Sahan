import type { ApiUsageDay } from "@/lib/data/api-clients";

export interface UsageBar {
  day: string;
  ok: number;
  limited: number;
  failed: number;
}

const DAY_MS = 86_400_000;
const key = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * One bar per UTC day, oldest first, starting at the UTC day of `sinceMs`.
 * Days without a row are zero. Rows outside the window are dropped.
 */
export function usageBars(rows: Pick<ApiUsageDay, "day" | "ok" | "limited" | "failed">[], sinceMs: number, days: number): UsageBar[] {
  const start = Date.UTC(new Date(sinceMs).getUTCFullYear(), new Date(sinceMs).getUTCMonth(), new Date(sinceMs).getUTCDate());
  const byDay = new Map(rows.map((row) => [key(row.day.getTime()), row]));
  return Array.from({ length: days }, (_, i) => {
    const day = key(start + i * DAY_MS);
    const row = byDay.get(day);
    return { day, ok: row?.ok ?? 0, limited: row?.limited ?? 0, failed: row?.failed ?? 0 };
  });
}
