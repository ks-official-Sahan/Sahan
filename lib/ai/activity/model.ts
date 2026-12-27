import type { AiAttempt, AiRunReport } from "@sahan-sac/ai-core/providers";

import type { ModelPrice } from "@sahan-sac/ai-core/catalog";

import type { AiRequestRowInput, AiUsageTotalInput } from "@/lib/data/ai-activity";

// The AI request log's rules, with no storage and no Next.js: how one run
// becomes attempt rows and daily totals, and how the Activity URL is read.
// Nothing here ever sees a prompt or a reply; the report carries sizes only.

// The last three follow the blog's Chain: writing in steps, the editor tools and the Topic queue.
export const AI_PURPOSES = ["chat", "chat-playground", "chat-drafts", "blog", "seo", "image", "blog-steps", "blog-tools", "blog-queue"] as const;
export type AiPurpose = (typeof AI_PURPOSES)[number];

const PURPOSE_LABELS: Readonly<Record<AiPurpose, string>> = {
  chat: "Chat",
  "chat-playground": "Chat playground",
  "chat-drafts": "Chat drafts",
  blog: "Blog",
  seo: "SEO",
  image: "Image",
  "blog-steps": "Blog steps",
  "blog-tools": "Blog tools",
  "blog-queue": "Blog queue",
};

/** A purpose for display. An old row can hold a purpose that is no longer used: it shows as saved. */
export function purposeLabel(purpose: string): string {
  return (PURPOSE_LABELS as Record<string, string | undefined>)[purpose] ?? purpose;
}

/** A duration for display: whole milliseconds under a second, else seconds with one decimal. */
export function formatMs(ms: number): string {
  const whole = Math.round(ms);
  return whole < 1000 ? `${whole} ms` : `${(whole / 1000).toFixed(1)} s`;
}

export const AI_RESULTS = ["ok", "failed", "cancelled"] as const;
export type AiLogResult = (typeof AI_RESULTS)[number];

/** Micro-dollars as dollars with four decimals (no currency conversion; the caller says "estimated"). */
export function formatMicros(micros: number): string {
  return `$${(micros / 1_000_000).toLocaleString("en", { minimumFractionDigits: 4, maximumFractionDigits: 4 })}`;
}

export const ACTIVITY_PAGE_SIZE = 50;
export const ANALYTICS_PERIODS = [7, 30, 90] as const;
export type AnalyticsPeriod = (typeof ANALYTICS_PERIODS)[number];
export const ANALYTICS_VIEWS = ["provider", "model", "purpose"] as const;
export type AnalyticsView = (typeof ANALYTICS_VIEWS)[number];

/** Rough, as ai-core's own estimate: four characters to a token. Used only for cancelled attempts. */
const CHARS_PER_TOKEN = 4;

/** The price in force for a provider's model, in USD per million tokens; null when unknown. */
export type PriceFor = (providerId: string, model: string | null) => ModelPrice | null;

export interface AiRunPlan {
  requests: AiRequestRowInput[];
  totals: AiUsageTotalInput[];
}

/**
 * Rows for one run. Every attempt counts, cancelled ones too, with tokens
 * estimated from the prompt length. A cost is fixed now, from the price in
 * force. An unknown cost stays null and counts as unpriced, never zero: tokens
 * with no known price, or a success that reported no tokens (every image)
 * unless the model is free. A failure without tokens cost nothing. `price` null
 * means the configuration could not be read, so every attempt is unpriced.
 */
export function planRun(report: AiRunReport, requestId: string, now: Date, price: PriceFor | null): AiRunPlan {
  const requests: AiRequestRowInput[] = [];
  const totals = new Map<string, AiUsageTotalInput>();
  const day = now.toISOString().slice(0, 10);

  const add = (attempt: AiAttempt, result: AiLogResult) => {
    const cancelled = result === "cancelled";
    const inputTokens = cancelled ? Math.ceil(report.promptChars / CHARS_PER_TOKEN) : (attempt.usage?.inputTokens ?? null);
    const outputTokens = cancelled ? null : (attempt.usage?.outputTokens ?? null);
    const providerId = attempt.group ?? attempt.provider;
    const model = attempt.model ?? null;
    const ms = Math.max(0, Math.round(attempt.ms));
    const tokens = (inputTokens ?? 0) + (outputTokens ?? 0);
    // USD per million tokens times tokens is micro-dollars, so no further scaling.
    const rate = price ? price(providerId, model) : null;
    const free = rate !== null && rate.input === 0 && rate.output === 0;
    let costMicros: number | null = null;
    if (price !== null && tokens === 0 && (result !== "ok" || free)) costMicros = 0;
    else if (rate && tokens > 0) costMicros = Math.round((inputTokens ?? 0) * rate.input + (outputTokens ?? 0) * rate.output);

    requests.push({
      requestId,
      purpose: report.purpose,
      providerId,
      model,
      effort: attempt.effort ?? null,
      result,
      errorClass: cancelled ? null : (attempt.errorClass ?? null),
      ms,
      inputTokens,
      outputTokens,
      estimated: cancelled,
      costMicros,
      createdAt: now,
    });

    const key = `${providerId}\u0000${model ?? ""}`;
    const total = totals.get(key) ?? {
      day,
      providerId,
      model: model ?? "",
      purpose: report.purpose,
      requests: 0,
      failures: 0,
      inputTokens: 0,
      outputTokens: 0,
      ms: 0,
      costMicros: 0,
      unpriced: 0,
    };
    total.requests += 1;
    if (result === "failed") total.failures += 1;
    total.inputTokens += inputTokens ?? 0;
    total.outputTokens += outputTokens ?? 0;
    total.ms += ms;
    if (costMicros === null) total.unpriced += 1;
    else total.costMicros += costMicros;
    totals.set(key, total);
  };

  for (const attempt of report.attempts) add(attempt, attempt.ok ? "ok" : "failed");
  for (const attempt of report.cancelled ?? []) add(attempt, "cancelled");
  return { requests, totals: [...totals.values()] };
}

export interface ActivityFilter {
  providerId?: string;
  model?: string;
  purpose?: AiPurpose;
  result?: AiLogResult;
}

export interface ActivityQuery {
  filter: ActivityFilter;
  before?: { createdAt: Date; id: string };
  period: AnalyticsPeriod;
  view: AnalyticsView;
}

const PROVIDER_ID = /^[a-z0-9-]{1,40}$/;
const MODEL = /^[A-Za-z0-9._:/-]{1,120}$/;
const CURSOR = /^(\d{13})_([a-z0-9]{1,40})$/;

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/** Reads the Activity URL strictly: a value that does not match is dropped, never passed to the database. */
export function parseActivityQuery(params: Record<string, string | string[] | undefined>): ActivityQuery {
  const query: ActivityQuery = { filter: {}, period: 30, view: "provider" };
  const period = Number(one(params.period));
  const view = one(params.view);
  if ((ANALYTICS_PERIODS as readonly number[]).includes(period)) query.period = period as AnalyticsPeriod;
  if (view && (ANALYTICS_VIEWS as readonly string[]).includes(view)) query.view = view as AnalyticsView;
  const providerId = one(params.provider);
  const model = one(params.model);
  const purpose = one(params.purpose);
  const result = one(params.result);
  const before = one(params.before);
  if (providerId && PROVIDER_ID.test(providerId)) query.filter.providerId = providerId;
  if (model && MODEL.test(model)) query.filter.model = model;
  if (purpose && (AI_PURPOSES as readonly string[]).includes(purpose)) query.filter.purpose = purpose as AiPurpose;
  if (result && (AI_RESULTS as readonly string[]).includes(result)) query.filter.result = result as AiLogResult;
  const match = before ? CURSOR.exec(before) : null;
  if (match) query.before = { createdAt: new Date(Number(match[1])), id: match[2]! };
  return query;
}

/** The Activity address for a page, keeping the filters. */
export function activityHref(filter: ActivityFilter, before?: string): string {
  const search = new URLSearchParams();
  if (filter.providerId) search.set("provider", filter.providerId);
  if (filter.model) search.set("model", filter.model);
  if (filter.purpose) search.set("purpose", filter.purpose);
  if (filter.result) search.set("result", filter.result);
  if (before) search.set("before", before);
  const text = search.toString();
  return text ? `/admin/ai/activity?${text}` : "/admin/ai/activity";
}

/** The cursor for the page after `row`. */
export function activityCursor(row: { createdAt: Date; id: string }): string {
  return `${row.createdAt.getTime()}_${row.id}`;
}

/** A cost for display. Null means the attempt is unpriced: show "Unknown", never zero. */
export function costLabel(costMicros: number | null): string {
  return costMicros === null ? "Unknown" : `~${formatMicros(costMicros)}`;
}
