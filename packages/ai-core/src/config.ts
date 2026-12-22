import { z } from "zod";

import type { ModelPrice } from "./catalog";

// The saved AI configuration and its resolution to an ordered chain. Pure: no
// database, Redis or Next.js. This version holds only provider switches; later
// tickets add chains, models and limits. Values are sparse: an absent switch is on.

/** The largest price a developer may enter, USD per million tokens: above every published rate by a wide margin. */
export const PRICE_MAX = 1000;

export const modelPriceSchema = z.object({
  input: z.number().finite().min(0).max(PRICE_MAX),
  output: z.number().finite().min(0).max(PRICE_MAX),
});

/** `.loose()` keeps keys this version does not know, so a read and a later save never drop them. */
export const aiConfigSchema = z
  .object({
    providers: z.record(z.string(), z.object({ enabled: z.boolean().optional() }).loose()).optional(),
    // The chatbot and blog AI switches an admin saves (availability.ts). Absent = never saved.
    switches: z
      .object({ chatbot: z.boolean().optional(), blog: z.boolean().optional() })
      .loose()
      .optional(),
    // A developer's price changes, USD per million tokens, by provider then model (#138).
    prices: z.record(z.string(), z.record(z.string(), modelPriceSchema)).optional(),
  })
  .loose();

export type AiConfig = z.infer<typeof aiConfigSchema>;
export type SavedSwitches = NonNullable<AiConfig["switches"]>;

/** A developer's price for one model, or undefined when it is not changed. */
export function changedPrices(config: AiConfig, providerId: string): Record<string, ModelPrice> {
  return config.prices?.[providerId] ?? {};
}

export type SkipReason = "off" | "not_configured" | "needs_paid_use";

/** One provider as the resolver sees it. `name`/`model` are null when it is not configured. */
export interface ChainCandidate {
  id: string;
  paid: boolean;
  missing: readonly string[];
  name: string | null;
  model: string | null;
}

export interface ChainEntry {
  name: string;
  group: string;
  model: string | null;
}

export interface ChainSkip {
  provider: string;
  model: string | null;
  reason: SkipReason;
}

/** Providers that start blocked: on only after a developer switches them on (spec 5.4). */
const OFF_UNTIL_ALLOWED = new Set(["voyage"]);

export function providerOn(config: AiConfig, id: string): boolean {
  const enabled = config.providers?.[id]?.enabled;
  return enabled ?? !OFF_UNTIL_ALLOWED.has(id);
}

/**
 * Ordered entries (free first, then paid, each in candidate order) and the
 * candidates left out, each with one reason. Candidates are given in the order
 * the operator sees them; the resolver never reorders them by speed.
 */
export function resolveChain(input: { candidates: readonly ChainCandidate[]; config: AiConfig; paidAllowed: boolean }): {
  entries: ChainEntry[];
  skipped: ChainSkip[];
} {
  const free: ChainEntry[] = [];
  const paid: ChainEntry[] = [];
  const skipped: ChainSkip[] = [];
  for (const candidate of input.candidates) {
    const reason = skipReason(candidate, input);
    if (reason) {
      skipped.push({ provider: candidate.id, model: candidate.model, reason });
      continue;
    }
    const entry: ChainEntry = { name: candidate.name!, group: candidate.id, model: candidate.model };
    (candidate.paid ? paid : free).push(entry);
  }
  return { entries: [...free, ...paid], skipped };
}

function skipReason(candidate: ChainCandidate, input: { config: AiConfig; paidAllowed: boolean }): SkipReason | null {
  if (!providerOn(input.config, candidate.id)) return "off";
  if (candidate.missing.length > 0) return "not_configured";
  if (candidate.paid && !input.paidAllowed) return "needs_paid_use";
  return null;
}
