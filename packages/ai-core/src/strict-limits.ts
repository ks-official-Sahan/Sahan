import { z } from "zod";

import { CLAUDE_HEADROOM, type Effort } from "./models";

// Strict limits (ticket #152, spec 9): a provider's limit that a request can never pass.
// Pure rules only: the counters live in the app's database, and every request reserves
// its largest possible use before it is sent. Requests, tokens and Cloudflare's neurons, no cost. Days,
// months and minutes are UTC. Voyage always has a total; its allowance is a constant.

/** Voyage's free allowance per account, in tokens. Its docs state no monthly reset, so it is one-time. */
export const VOYAGE_FREE_TOKENS = 200_000_000;
/** Without a saved total, Voyage stops for good at this share of its free allowance. */
export const VOYAGE_DEFAULT_TOTAL_TOKENS = VOYAGE_FREE_TOKENS * 0.9;

/** Cloudflare Workers AI's free allowance per account and UTC day. Use above it is billed on a Workers Paid plan. */
export const CLOUDFLARE_FREE_NEURONS = 10_000;
/** Without a saved value, Cloudflare stops for the day at 95% of its free allowance. */
export const CLOUDFLARE_DEFAULT_DAILY_NEURONS = 9_500;

/**
 * Neurons per million tokens, [input, output], from Cloudflare's price list:
 * https://developers.cloudflare.com/workers-ai/platform/pricing/ (read 2026-12-26).
 */
const NEURON_RATES: Readonly<Record<string, readonly [number, number]>> = {
  "@cf/openai/gpt-oss-120b": [31818, 68182],
  "@cf/openai/gpt-oss-20b": [18182, 27273],
};
/** A model not listed above counts at the highest rates on that page, so it is never counted too low. */
const HIGHEST_NEURON_RATE = [60000, 443756] as const;

/** The neurons a Workers AI call uses, rounded up. */
export function neuronsFor(model: string | undefined, tokens: { input: number; output: number }): number {
  const [input, output] = model !== undefined && Object.hasOwn(NEURON_RATES, model) ? NEURON_RATES[model]! : HIGHEST_NEURON_RATE;
  return Math.ceil((tokens.input * input + tokens.output * output) / 1_000_000);
}

/** A value a developer may enter: a positive whole count of requests or tokens. */
const count = z.number().int().positive().max(1e12);
const pair = z.object({ requests: count.optional(), tokens: count.optional() }).strict();

export const strictLimitsSchema = z
  .object({
    minute: pair.optional(),
    day: pair.optional(),
    month: pair.optional(),
    total: pair.optional(),
    /** Tokens already used on the same account outside this app. Counts towards `total` only. */
    usedElsewhere: z.number().int().min(0).max(1e12).optional(),
    /** Cloudflare only: neurons per UTC day. */
    dailyNeurons: count.optional(),
  })
  .strict();

export type StrictLimits = z.infer<typeof strictLimitsSchema>;
export type StrictKind = "minute" | "day" | "month" | "total";

export interface StrictWindow {
  kind: StrictKind;
  /** ISO time the window starts, UTC. The total window has one fixed start. */
  start: string;
  requests: number | null;
  tokens: number | null;
  /** Tokens already used outside this app, added to the counter before the check. */
  offset: number;
  /** Set when `tokens` is a number of neurons (Cloudflare), counted apart from tokens. */
  unit?: "neurons";
}

const TOTAL_START = "1970-01-01T00:00:00.000Z";
const KINDS: readonly StrictKind[] = ["minute", "day", "month", "total"];

/** The limits that apply to a provider: its saved ones, with Voyage's default total or Cloudflare's default daily neurons when none is saved. Null when none apply. */
export function effectiveStrict(saved: StrictLimits | undefined, providerId: string): StrictLimits | null {
  if (providerId === "voyage" && saved?.total?.tokens === undefined) {
    return { ...(saved ?? {}), total: { ...(saved?.total ?? {}), tokens: VOYAGE_DEFAULT_TOTAL_TOKENS } };
  }
  if (providerId === "cloudflare" && saved?.dailyNeurons === undefined) return { ...(saved ?? {}), dailyNeurons: CLOUDFLARE_DEFAULT_DAILY_NEURONS };
  return saved && Object.keys(saved).length > 0 ? saved : null;
}

/** The windows that carry a limit, in the fixed order reservations lock them. One clock, so all windows agree. */
export function strictWindows(limits: StrictLimits, now: Date): StrictWindow[] {
  const iso = now.toISOString();
  const starts: Record<StrictKind, string> = {
    minute: `${iso.slice(0, 16)}:00.000Z`,
    day: `${iso.slice(0, 10)}T00:00:00.000Z`,
    month: `${iso.slice(0, 7)}-01T00:00:00.000Z`,
    total: TOTAL_START,
  };
  const windows: StrictWindow[] = [];
  for (const kind of KINDS) {
    const pairLimit = limits[kind];
    if (!pairLimit || (pairLimit.requests === undefined && pairLimit.tokens === undefined)) continue;
    windows.push({
      kind,
      start: starts[kind],
      requests: pairLimit.requests ?? null,
      tokens: pairLimit.tokens ?? null,
      offset: kind === "total" && pairLimit.tokens !== undefined ? (limits.usedElsewhere ?? 0) : 0,
    });
  }
  if (limits.dailyNeurons !== undefined) windows.push({ kind: "day", start: starts.day, requests: null, tokens: limits.dailyNeurons, offset: 0, unit: "neurons" });
  return windows;
}

/** Allowance per message for the chat template and role tokens, in tokens. A bound, not a count. */
const PER_MESSAGE_ALLOWANCE = 64;
const MESSAGES = 2;
const utf8 = (text: string) => new TextEncoder().encode(text).length;

/**
 * The largest use a call can have, as one request and a token bound: the UTF-8 bytes of
 * everything sent, plus a fixed allowance per message, plus the output cap that is really
 * sent (the caller's maxTokens, plus Claude's effort headroom). Null when there is no
 * output cap, so the caller must refuse. Bytes bound tokens because a token is never shorter.
 */
export function ceilingUse(input: { prompt: { system: string; user: string }; jsonSchema?: unknown; maxTokens?: number; effort?: Effort }): { requests: 1; tokens: number; input: number; output: number } | null {
  if (input.maxTokens === undefined) return null;
  const schemaBytes = input.jsonSchema === undefined ? 0 : utf8(JSON.stringify(input.jsonSchema));
  const input_ = utf8(input.prompt.system) + utf8(input.prompt.user) + schemaBytes + PER_MESSAGE_ALLOWANCE * MESSAGES;
  const output = input.maxTokens + (input.effort ? CLAUDE_HEADROOM[input.effort] : 0);
  return { requests: 1, tokens: input_ + output, input: input_, output };
}

/** Why a developer's strict limits cannot be saved, or null. Voyage's total is required and within its allowance; Cloudflare's daily neurons stay within theirs. */
export function checkStrictSave(providerId: string, next: StrictLimits | undefined): "total_required" | "above_allowance" | null {
  if (providerId === "cloudflare") return (next?.dailyNeurons ?? 0) > CLOUDFLARE_FREE_NEURONS ? "above_allowance" : null;
  if (providerId !== "voyage") return null;
  const total = next?.total?.tokens;
  if (total === undefined) return "total_required";
  if (total > VOYAGE_FREE_TOKENS) return "above_allowance";
  return null;
}
