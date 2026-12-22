import { z } from "zod";

import { CLAUDE_HEADROOM, type Effort } from "./models";

// Strict limits (ticket #152, spec 9): a provider's limit that a request can never pass.
// Pure rules only: the counters live in the app's database, and every request reserves
// its largest possible use before it is sent. Requests and tokens only, no cost. Days,
// months and minutes are UTC. Voyage always has a total; its allowance is a constant.

/** Voyage's free allowance per account, in tokens. Its docs state no monthly reset, so it is one-time. */
export const VOYAGE_FREE_TOKENS = 200_000_000;
/** Without a saved total, Voyage stops for good at this share of its free allowance. */
export const VOYAGE_DEFAULT_TOTAL_TOKENS = VOYAGE_FREE_TOKENS * 0.9;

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
}

const TOTAL_START = "1970-01-01T00:00:00.000Z";
const KINDS: readonly StrictKind[] = ["minute", "day", "month", "total"];

/** The limits that apply to a provider: its saved ones, with Voyage's default total when none is saved. Null when none apply. */
export function effectiveStrict(saved: StrictLimits | undefined, providerId: string): StrictLimits | null {
  if (providerId === "voyage" && saved?.total?.tokens === undefined) {
    return { ...(saved ?? {}), total: { ...(saved?.total ?? {}), tokens: VOYAGE_DEFAULT_TOTAL_TOKENS } };
  }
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
export function ceilingUse(input: { prompt: { system: string; user: string }; jsonSchema?: unknown; maxTokens?: number; effort?: Effort }): { requests: 1; tokens: number } | null {
  if (input.maxTokens === undefined) return null;
  const schemaBytes = input.jsonSchema === undefined ? 0 : utf8(JSON.stringify(input.jsonSchema));
  const input_ = utf8(input.prompt.system) + utf8(input.prompt.user) + schemaBytes + PER_MESSAGE_ALLOWANCE * MESSAGES;
  const output = input.maxTokens + (input.effort ? CLAUDE_HEADROOM[input.effort] : 0);
  return { requests: 1, tokens: input_ + output };
}

/** Why a developer's strict limits cannot be saved, or null. Voyage's total is required and within its allowance. */
export function checkStrictSave(providerId: string, next: StrictLimits | undefined): "total_required" | "above_allowance" | null {
  if (providerId !== "voyage") return null;
  const total = next?.total?.tokens;
  if (total === undefined) return "total_required";
  if (total > VOYAGE_FREE_TOKENS) return "above_allowance";
  return null;
}
