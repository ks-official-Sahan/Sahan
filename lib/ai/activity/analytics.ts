import { nearLimit, usedSoFar, type LimitsConfig, type Metric, type Period, type UsageInput, type UsageRow } from "@sahan-sac/ai-core/limits";

import type { AiUsageDayRow } from "@/lib/data/ai-activity";
import { usageForLimits } from "@/lib/ai/limits-usage";

import type { AnalyticsView } from "./model";

// The Activity analytics, pure: no database and no Next.js. Every figure comes
// from the daily totals (ai_usage_daily), never from the request log. Days and
// months are UTC. Costs are estimates. An average divides by the count it names:
// tokens and time by requests, cost by the requests that have a known price.

const DAY_MS = 86_400_000;
const MONTH_DAYS = 30;

/** The UTC days of a period, oldest first, ending today. */
export function analyticsDays(now: Date, period: number): string[] {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Array.from({ length: period }, (_, i) => new Date(today - (period - 1 - i) * DAY_MS).toISOString().slice(0, 10));
}

/** A mean over a count, or null when there is nothing to divide by. */
export function averageOf(total: number, count: number): number | null {
  return count > 0 ? total / count : null;
}

interface Totals {
  requests: number;
  failures: number;
  inputTokens: number;
  outputTokens: number;
  costMicros: number;
  unpriced: number;
  ms: number;
}

const EMPTY: Totals = { requests: 0, failures: 0, inputTokens: 0, outputTokens: 0, costMicros: 0, unpriced: 0, ms: 0 };

function add(into: Totals, row: AiUsageDayRow): void {
  into.requests += row.requests;
  into.failures += row.failures;
  into.inputTokens += row.inputTokens;
  into.outputTokens += row.outputTokens;
  into.costMicros += row.costMicros;
  into.unpriced += row.unpriced;
  into.ms += row.ms;
}

export interface GroupSummary extends Totals {
  key: string;
  pricedRequests: number;
  avgTokens: number | null;
  /** Per priced request: estimated, in millionths of a US dollar. */
  avgCostMicros: number | null;
  /** Per request, in milliseconds. */
  avgMs: number | null;
  /** Averages per day of the period (days with no use count as zero). */
  perDay: { requests: number; costMicros: number };
  /** The daily average times 30, so a period that crosses a month edge is not halved. */
  perMonth: { requests: number; costMicros: number };
}

/** Per group (provider, model or purpose), largest first. Rows outside `days` are ignored. */
export function summarize(rows: readonly AiUsageDayRow[], days: readonly string[], view: AnalyticsView): GroupSummary[] {
  const inPeriod = new Set(days);
  const groups = new Map<string, Totals>();
  for (const row of rows) {
    if (!inPeriod.has(row.day)) continue;
    const key = view === "provider" ? row.providerId : view === "model" ? `${row.providerId} / ${row.model || "model unknown"}` : row.purpose;
    const total = groups.get(key) ?? { ...EMPTY };
    add(total, row);
    groups.set(key, total);
  }
  return [...groups]
    .map(([key, t]): GroupSummary => ({
      ...t,
      key,
      pricedRequests: t.requests - t.unpriced,
      avgTokens: averageOf(t.inputTokens + t.outputTokens, t.requests),
      avgCostMicros: averageOf(t.costMicros, t.requests - t.unpriced),
      avgMs: averageOf(t.ms, t.requests),
      perDay: { requests: t.requests / days.length, costMicros: t.costMicros / days.length },
      perMonth: { requests: (t.requests * MONTH_DAYS) / days.length, costMicros: (t.costMicros * MONTH_DAYS) / days.length },
    }))
    .sort((a, b) => b.requests - a.requests || a.key.localeCompare(b.key));
}

export interface DayTotal {
  day: string;
  requests: number;
  costMicros: number;
  unpriced: number;
}

/** One entry per day of the period, zero where nothing was used. */
export function dailyTotals(rows: readonly AiUsageDayRow[], days: readonly string[]): DayTotal[] {
  const byDay = new Map<string, DayTotal>(days.map((day) => [day, { day, requests: 0, costMicros: 0, unpriced: 0 }]));
  for (const row of rows) {
    const total = byDay.get(row.day);
    if (!total) continue;
    total.requests += row.requests;
    total.costMicros += row.costMicros;
    total.unpriced += row.unpriced;
  }
  return days.map((day) => byDay.get(day)!);
}

export interface LimitMeter {
  scope: "provider" | "model";
  providerId: string;
  model: string | null;
  period: Period;
  metric: Metric;
  limit: number;
  /** Null when the usage (or a cost, for an unpriced attempt) cannot be known. */
  used: number | null;
  percent: number | null;
  state: "ok" | "near" | "reached" | "unknown";
}

/** Every limit that is set, for today and this month, with the use so far (limits.ts usedSoFar). */
export function limitMeters(limits: LimitsConfig | undefined, usage: UsageInput): LimitMeter[] {
  const meters: LimitMeter[] = [];
  const scopes: Array<{ scope: "provider" | "model"; providerId: string; model: string | null; set: Record<string, unknown> | undefined; match: (r: UsageRow) => boolean }> = [];
  for (const [providerId, set] of Object.entries(limits?.providers ?? {})) {
    scopes.push({ scope: "provider", providerId, model: null, set, match: (r) => r.providerId === providerId });
  }
  for (const [providerId, byModel] of Object.entries(limits?.models ?? {})) {
    for (const [model, set] of Object.entries(byModel)) {
      scopes.push({ scope: "model", providerId, model, set, match: (r) => r.providerId === providerId && r.model === model });
    }
  }
  for (const { scope, providerId, model, set, match } of scopes) {
    for (const period of ["daily", "monthly"] as const) {
      for (const metric of ["requests", "tokens", "cost"] as const) {
        const limit = (set as Record<string, Record<string, number | undefined> | undefined>)[period]?.[metric];
        if (limit === undefined) continue;
        const used = usage.kind === "rows" ? usedSoFar({ usage, match, period, metric }) : null;
        const state = used === null ? "unknown" : used >= limit ? "reached" : nearLimit(used, limit) ? "near" : "ok";
        meters.push({ scope, providerId, model, period, metric, limit, used, percent: used === null ? null : Math.floor((used * 100) / limit), state });
      }
    }
  }
  return meters;
}

const STATE_TEXT: Record<LimitMeter["state"], string> = { ok: "Under 80%", near: "80% or more of the limit", reached: "Reached", unknown: "Unknown" };

/** A limit as one line of text, so the state never depends on colour. */
export function meterText(meter: LimitMeter): string {
  const show = (value: number) => (meter.metric === "cost" ? formatMicros(value) : value.toLocaleString("en-US"));
  const used = meter.used === null ? "Unknown" : show(meter.used);
  const percent = meter.percent === null ? "" : ` (${meter.percent}%)`;
  return `${used} of ${show(meter.limit)} ${meter.metric}${percent}. ${STATE_TEXT[meter.state]}.`;
}

/** Whole micro-dollars as a dollar amount. Callers say "estimated" next to it. */
export function formatMicros(micros: number): string {
  return `$${(micros / 1_000_000).toFixed(4)}`;
}

export interface AnalyticsInput {
  /** The saved configuration: its limits, or unreadable (no limits shown). */
  config: { kind: "saved"; limits: LimitsConfig | undefined } | { kind: "unreadable" };
}

/** The period's rows and the limit meters: one grouped read for the period, and one more only when a limit is set. */
export async function loadActivityAnalytics(
  config: AnalyticsInput["config"],
  period: number,
  deps: { read: (fromDay: string, toDay: string) => Promise<AiUsageDayRow[]>; now: Date },
): Promise<{ days: string[]; rows: AiUsageDayRow[]; meters: LimitMeter[] }> {
  const days = analyticsDays(deps.now, period);
  const limits = config.kind === "saved" ? config.limits : undefined;
  const [rows, usage] = await Promise.all([
    deps.read(days[0]!, days.at(-1)!),
    config.kind === "saved" ? usageForLimits({ limits }, { read: deps.read, now: deps.now }) : Promise.resolve(null),
  ]);
  return { days, rows, meters: usage ? limitMeters(limits, usage) : [] };
}
