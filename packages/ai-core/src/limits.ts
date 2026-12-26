import { z } from "zod";

import { strictLimitsSchema } from "./strict-limits";

// Usage limits per provider and per model (ticket #142, spec 9). Pure: the usage
// rows are read by the app and passed in, and the price of a model is given as a
// function. Days and months are UTC, like the usage table. Cost is in whole
// micro-dollars, the same unit as the request log. A cost is the one the recorder
// stored when each attempt ran, so a later price change never moves past use. Soft
// limits: requests already running may pass one slightly.

const count = z.number().int().positive().max(1e12);
const values = z.object({ requests: count.optional(), tokens: count.optional(), cost: count.optional() }).loose();
export const limitSetSchema = z.object({ daily: values.optional(), monthly: values.optional() }).loose();
/** Sparse: a provider or model with no limit is absent. A model's limit never sits above its provider's (saved so by the core). */
export const limitsSchema = z
  .object({
    providers: z.record(z.string(), limitSetSchema).optional(),
    models: z.record(z.string(), z.record(z.string(), limitSetSchema)).optional(),
    /** Strict limits per provider (strict-limits.ts, ticket #152). Sparse: a provider with none is absent. */
    strict: z.record(z.string(), strictLimitsSchema).optional(),
  })
  .loose();

export type LimitValues = z.infer<typeof values>;
export type LimitSet = z.infer<typeof limitSetSchema>;
export type LimitsConfig = z.infer<typeof limitsSchema>;
export type Period = "daily" | "monthly";
export type Metric = "requests" | "tokens" | "cost";
export const METRICS: readonly Metric[] = ["requests", "tokens", "cost"];
export const PERIODS: readonly Period[] = ["daily", "monthly"];

/**
 * Daily limits that apply with nothing saved, just under what the provider gives away. A soft limit, like a saved
 * one. A provider that publishes no figure has none here: Gemini shows its limits only in AI Studio, NVIDIA nowhere.
 */
export interface DefaultLimit {
  /** Counted per model, or over all of the provider's `:free` models together. */
  per: "model" | "free_models";
  daily: { requests?: number; tokens?: number };
  /** The provider's own figure, in words, and the page it was read on. */
  official: string;
  url: string;
  checkedAt: string;
}

const OPENROUTER_DEFAULT: DefaultLimit = {
  per: "free_models",
  daily: { requests: 47 },
  official: "50 requests a day over all free models, for an account with less than 10 credits bought (1,000 a day from 10 credits)",
  url: "https://openrouter.ai/docs/api/reference/limits",
  checkedAt: "2026-12-26",
};

const DEFAULT_LIMITS: Readonly<Record<string, DefaultLimit>> = {
  groq: {
    per: "model",
    daily: { requests: 95, tokens: 190_000 },
    official: "100 requests and 200,000 tokens a day for each model on the free plan",
    url: "https://console.groq.com/docs/rate-limits?tab=free",
    checkedAt: "2026-12-26",
  },
  openrouter: OPENROUTER_DEFAULT,
  "openrouter-2": OPENROUTER_DEFAULT,
};

export function defaultLimit(providerId: string): DefaultLimit | null {
  return own(DEFAULT_LIMITS, providerId) ?? null;
}

/** The daily default left for a model once saved daily limits, on the provider or the model, replaced theirs. */
function defaultScope(input: { providerId: string; model: string | null; limits: LimitsConfig | undefined }) {
  const found = defaultLimit(input.providerId);
  const { model } = input;
  if (!found || model === null || (found.per === "free_models" && !model.endsWith(":free"))) return null;
  const saved = [own(input.limits?.providers, input.providerId)?.daily, own(own(input.limits?.models, input.providerId), model)?.daily];
  const daily = Object.fromEntries(Object.entries(found.daily).filter(([metric]) => saved.every((values) => values?.[metric as Metric] === undefined)));
  return found.per === "model"
    ? { scope: "model" as const, subject: model, set: { daily } as LimitSet, match: (r: UsageRow) => r.providerId === input.providerId && r.model === model }
    : { scope: "provider" as const, subject: `the free models of ${input.providerId}`, set: { daily } as LimitSet, match: (r: UsageRow) => r.providerId === input.providerId && r.model.endsWith(":free") };
}

export interface UsageRow {
  /** UTC day, YYYY-MM-DD. */
  day: string;
  providerId: string;
  /** "" when no model was known. */
  model: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  /** Estimated cost stored when the attempts ran, in micro-dollars; summed over priced attempts only. */
  costMicros: number;
  /** Attempts whose cost was unknown (no known price, or the configuration unreadable). */
  unpriced: number;
}

/** The usage the resolver may use: rows read for this month (up to `now`), or a failed read. */
export type UsageInput = { kind: "unreadable" } | { kind: "rows"; now: Date; rows: readonly UsageRow[] };

export interface LimitHit {
  scope: "provider" | "model";
  /** The provider id, or the model id for a model limit. */
  subject: string;
  period: Period;
  metric: Metric;
  limit: number;
  used: number;
  /** ISO time the period starts again. */
  resetsAt: string;
}

export type LimitCheck = { status: "ok" } | { status: "reached"; hit: LimitHit } | { status: "unknown" };

export const UNKNOWN_LIMIT_TEXT = "This paid provider has a limit that cannot be checked now: its usage or a price is not available.";

export function hasLimits(limits: LimitsConfig | undefined): boolean {
  const sets = [...Object.values(limits?.providers ?? {}), ...Object.values(limits?.models ?? {}).flatMap((byModel) => Object.values(byModel))];
  return sets.some((set) => PERIODS.some((period) => set[period] !== undefined && METRICS.some((metric) => set[period]?.[metric] !== undefined)));
}

/** The UTC days a period covers, and when it next starts again. */
export function periodWindow(now: Date): { today: string; monthStart: string; resetsDaily: string; resetsMonthly: string } {
  const today = now.toISOString().slice(0, 10);
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  return {
    today,
    monthStart: `${today.slice(0, 8)}01`,
    resetsDaily: new Date(Date.UTC(year, month, now.getUTCDate() + 1)).toISOString(),
    resetsMonthly: new Date(Date.UTC(year, month + 1, 1)).toISOString(),
  };
}

function own<T>(record: Readonly<Record<string, T>> | undefined, key: string | null): T | undefined {
  if (!record || key === null || !Object.hasOwn(record, key)) return undefined;
  return record[key];
}

/**
 * Whether a call may go ahead, given its provider and model. Each limit that is set
 * is checked on its own: the provider's (all its rows) and the model's (its rows).
 * So the lower of the two applies, even when the saved model limit is higher.
 * A provider's built-in daily default counts too, for each measure with no saved daily limit.
 */
export function checkLimits(input: { providerId: string; model: string | null; limits: LimitsConfig | undefined; usage: UsageInput }): LimitCheck {
  const scopes = [
    { scope: "provider" as const, subject: input.providerId, set: own(input.limits?.providers, input.providerId), match: (r: UsageRow) => r.providerId === input.providerId },
    {
      scope: "model" as const,
      subject: input.model ?? "",
      set: input.model === null ? undefined : own(own(input.limits?.models, input.providerId), input.model),
      match: (r: UsageRow) => r.providerId === input.providerId && r.model === input.model,
    },
    ...[defaultScope(input)].filter((each) => each !== null),
  ];
  let unknown = false;
  for (const { scope, subject, set, match } of scopes) {
    if (!set) continue;
    for (const period of PERIODS) {
      for (const metric of METRICS) {
        const limit = set[period]?.[metric];
        if (limit === undefined) continue;
        if (input.usage.kind === "unreadable") {
          unknown = true;
          continue;
        }
        const used = usedSoFar({ usage: input.usage, match, period, metric });
        if (used === null) {
          unknown = true;
          continue;
        }
        if (used >= limit) {
          const { resetsDaily, resetsMonthly } = periodWindow(input.usage.now);
          return { status: "reached", hit: { scope, subject, period, metric, limit, used, resetsAt: period === "daily" ? resetsDaily : resetsMonthly } };
        }
      }
    }
  }
  return unknown ? { status: "unknown" } : { status: "ok" };
}

/** Use so far this period (today, or this month up to today) for the rows `match` selects; null when a cost is unknown. */
export function usedSoFar(input: { usage: Extract<UsageInput, { kind: "rows" }>; match: (row: UsageRow) => boolean; period: Period; metric: Metric }): number | null {
  const { today, monthStart } = periodWindow(input.usage.now);
  const from = input.period === "daily" ? today : monthStart;
  const inPeriod = input.usage.rows.filter((r) => input.match(r) && r.day >= from && r.day <= today);
  if (input.metric === "requests") return inPeriod.reduce((sum, r) => sum + r.requests, 0);
  if (input.metric === "tokens") return inPeriod.reduce((sum, r) => sum + r.inputTokens + r.outputTokens, 0);
  // A cost is only as good as its least known row: one unpriced attempt makes the total unknown, never a smaller number.
  if (inPeriod.some((r) => r.unpriced > 0)) return null;
  return inPeriod.reduce((sum, r) => sum + r.costMicros, 0);
}

/** At or above 80% of a limit: the warning threshold (design 9). Integer maths, so no rounding edge. */
export function nearLimit(used: number, limit: number): boolean {
  return used * 5 >= limit * 4;
}

export function formatMetric(metric: Metric, value: number): string {
  if (metric === "cost") return `$${(value / 1_000_000).toFixed(4)}`;
  return `${value} ${metric}`;
}

const PERIOD_TEXT: Record<Period, string> = { daily: "Daily", monthly: "Monthly" };

/** The skip reason's detail: which limit, how far it got, and when it resets (UTC). */
export function describeLimit(hit: LimitHit): string {
  const resets = `${hit.resetsAt.slice(0, 16).replace("T", " ")} UTC`;
  return `${PERIOD_TEXT[hit.period]} ${hit.metric} limit for ${hit.subject} reached (${formatMetric(hit.metric, hit.used)} used of ${formatMetric(hit.metric, hit.limit)}). Resets ${resets}.`;
}
