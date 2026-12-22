import { hasLimits, periodWindow, usedSoFar, type Metric, type Period, type PriceOf, type UsageInput, type UsageRow } from "@sahan-sac/ai-core/limits";
import type { AiConfig } from "@sahan-sac/ai-core/config";

import { log } from "@/lib/log";

// The usage the limits are checked against (ticket #142, spec 9). Read only when
// a limit is set, in one grouped query from the first of the month to today (UTC).
// A failed read never throws: the resolver then skips paid providers that have a
// limit and lets free ones continue. Only the error's name is logged.

export interface LimitUsageDeps {
  /** One grouped query: rows for UTC days from `fromDay` to `toDay`, both inclusive. */
  read: (fromDay: string, toDay: string) => Promise<UsageRow[]>;
  now: Date;
}

export async function usageForLimits(config: AiConfig | null, deps: LimitUsageDeps): Promise<UsageInput | null> {
  if (!config || !hasLimits(config.limits)) return null;
  const { today, monthStart } = periodWindow(deps.now);
  try {
    return { kind: "rows", now: deps.now, rows: await deps.read(monthStart, today) };
  } catch (error) {
    log.warn("AI usage could not be read for limits", { error: error instanceof Error ? error.name : "unknown" });
    return { kind: "unreadable" };
  }
}

/** What a limit screen shows beside each limit: use today and this month, per metric. Null in a value means unknown. */
export type UsedSoFar = Record<Period, Record<Metric, number | null>>;

const UNKNOWN_USED: UsedSoFar = {
  daily: { requests: null, tokens: null, cost: null },
  monthly: { requests: null, tokens: null, cost: null },
};

/** Use so far for the rows of one provider (`model` omitted) or one model. Null when no limit set, so nothing was read. */
export function usedBy(usage: UsageInput | null, scope: { providerId: string; model?: string }, priceOf: PriceOf): UsedSoFar | null {
  if (!usage) return null;
  if (usage.kind === "unreadable") return UNKNOWN_USED;
  const match = (row: UsageRow) => row.providerId === scope.providerId && (scope.model === undefined || row.model === scope.model);
  const value = (period: Period, metric: Metric) => usedSoFar({ usage, match, period, metric, priceOf });
  return {
    daily: { requests: value("daily", "requests"), tokens: value("daily", "tokens"), cost: value("daily", "cost") },
    monthly: { requests: value("monthly", "requests"), tokens: value("monthly", "tokens"), cost: value("monthly", "cost") },
  };
}
