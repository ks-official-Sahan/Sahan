import { z } from "zod";

import { builtInModels, ownValue, resolvePrice, type ModelPrice } from "./catalog";
import { checkLimits, describeLimit, limitsSchema, UNKNOWN_LIMIT_TEXT, type UsageInput } from "./limits";
import { CLAUDE_DEFAULTS, paidFor, trainingGate, type Verdict } from "./policy";
import { mainChainSchema, purposeChainSchema } from "./chain";
import { isClaudeKeyProvider } from "./claude-keys";
import type { Effort, TextPurpose } from "./models";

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
    // paidUse: a developer's answer to "may this provider cost money?"; promptTraining: "may it receive chat messages?" (ticket #139).
    providers: z
      .record(z.string(), z.object({ enabled: z.boolean().optional(), paidUse: z.boolean().optional(), promptTraining: z.boolean().optional() }).loose())
      .optional(),
    // The chatbot and blog AI switches an admin saves (availability.ts). Absent = never saved.
    switches: z
      .object({ chatbot: z.boolean().optional(), blog: z.boolean().optional() })
      .loose()
      .optional(),
    // A developer's price changes, USD per million tokens, by provider then model (#138).
    prices: z.record(z.string(), z.record(z.string(), modelPriceSchema)).optional(),
    // Usage limits per provider and per model (limits.ts, ticket #142).
    limits: limitsSchema.optional(),
    // The saved Main chain, in order (chain.ts, ticket #140), and each purpose's choice: follow Main, Default or its own custom list (ticket #141). Absent = the Default chain.
    chains: z.object({ main: mainChainSchema.optional(), purposes: z.object({ blog: purposeChainSchema.optional(), chat: purposeChainSchema.optional() }).loose().optional() }).loose().optional(),
  })
  .loose();

export type AiConfig = z.infer<typeof aiConfigSchema>;
export type SavedSwitches = NonNullable<AiConfig["switches"]>;

/** A developer's price for one model, or undefined when it is not changed. */
export function changedPrices(config: AiConfig, providerId: string): Record<string, ModelPrice> {
  return config.prices?.[providerId] ?? {};
}

export type SkipReason = "off" | "not_configured" | "unknown_model" | "needs_paid_use" | "trains_on_prompts" | "limit_reached";

/** One provider as the resolver sees it. `name`/`model` are null when it is not configured. */
export interface ChainCandidate {
  id: string;
  paid: boolean;
  missing: readonly string[];
  name: string | null;
  model: string | null;
  /** What the provider's terms say about training on prompts (policy.ts). Absent means unknown. */
  training?: Verdict;
  /** Already answering from the environment alone, free or allowed by the environment's paid setting (adapters.ts). */
  answeringAtRelease?: boolean;
  /** A saved Main chain entry: its effort (only when the model accepts it), whether its model is known, and that it keeps the saved order. */
  effort?: Effort;
  modelKnown?: boolean;
  fromChain?: true;
}

export interface ChainEntry {
  name: string;
  group: string;
  model: string | null;
  /** Claude's effort for a granted provider (policy.ts CLAUDE_DEFAULTS). */
  effort?: Effort;
  /** Set on Claude when a saved grant moved it first for blog. */
  promoted?: true;
  /** Set when chat sends to a provider that already answered at release and has no developer decision yet. */
  warning?: "training_unreviewed";
  /** Costs money for this model. Set on a saved Main chain only (chain.ts startingPaid reads it). */
  paid?: boolean;
}

export interface ChainSkip {
  provider: string;
  model: string | null;
  reason: SkipReason;
  /** A sentence for people when the reason needs one: which limit was reached and when it resets. */
  detail?: string;
}

/** Providers that start blocked: on only after a developer switches them on (spec 5.4). */
const OFF_UNTIL_ALLOWED = new Set(["voyage"]);

/** Such a provider's switch belongs to developers only; every other switch is an ordinary one. */
export function offUntilAllowed(id: string): boolean {
  return OFF_UNTIL_ALLOWED.has(id);
}

export function providerOn(config: AiConfig, id: string): boolean {
  const enabled = config.providers?.[id]?.enabled;
  return enabled ?? !offUntilAllowed(id);
}

/**
 * Ordered entries (free first, then paid, each in candidate order) and the
 * candidates left out, each with one reason. Candidates are given in the order
 * the operator sees them; the resolver never reorders them by speed. Paid use and
 * prompt training are per provider (policy.ts); `purpose` is needed for the training
 * rule, which covers chat only. Once Claude is granted paid use, blog puts it first.
 */
export function resolveChain(input: { candidates: readonly ChainCandidate[]; config: AiConfig; paidAllowed: boolean; purpose?: TextPurpose; usage?: UsageInput }): {
  entries: ChainEntry[];
  skipped: ChainSkip[];
} {
  const free: ChainEntry[] = [];
  const paid: ChainEntry[] = [];
  const first: ChainEntry[] = [];
  const saved: ChainEntry[] = [];
  const skipped: ChainSkip[] = [];
  // A saved Main chain (candidates from candidatesFromChain) keeps its own order and models: no free-first, no Claude swap.
  const ordered = input.candidates.some((candidate) => candidate.fromChain === true);
  for (const candidate of input.candidates) {
    const reason = skipReason(candidate, input);
    if (reason) {
      skipped.push({ provider: candidate.id, model: candidate.model, reason });
      continue;
    }
    const entry: ChainEntry = { name: candidate.name!, group: candidate.id, model: candidate.model };
    if (candidate.effort) entry.effort = candidate.effort;
    if (ordered) entry.paid = candidate.paid;
    const granted = !ordered && input.config.providers?.[candidate.id]?.paidUse === true && isClaudeKeyProvider(candidate.id);
    if (granted && input.purpose) {
      Object.assign(entry, { model: CLAUDE_DEFAULTS[input.purpose].model, effort: CLAUDE_DEFAULTS[input.purpose].effort });
    }
    if (input.purpose === "chat" && chatTrainingGate(candidate, input.config) === "warning") entry.warning = "training_unreviewed";
    if (input.usage) {
      const detail = limitStop({ providerId: candidate.id, model: entry.model, paid: candidate.paid, config: input.config, usage: input.usage });
      if (detail) {
        skipped.push({ provider: candidate.id, model: entry.model, reason: "limit_reached", detail });
        continue;
      }
    }
    if (ordered) saved.push(entry);
    else if (granted && input.purpose === "blog") first.push({ ...entry, promoted: true });
    else (candidate.paid ? paid : free).push(entry);
  }
  return { entries: ordered ? saved : [...first, ...free, ...paid], skipped };
}

/**
 * Why a usage limit stops this call, as a sentence, or null when it may go ahead. The one rule for the
 * chain, images and the live test. A limit that cannot be checked stops paid providers only.
 */
export function limitStop(input: { providerId: string; model: string | null; paid: boolean; config: AiConfig; usage: UsageInput }): string | null {
  const check = checkLimits({ providerId: input.providerId, model: input.model, limits: input.config.limits, usage: input.usage });
  if (check.status === "reached") return describeLimit(check.hit);
  return check.status === "unknown" && input.paid ? UNKNOWN_LIMIT_TEXT : null;
}

/** A provider model's price for cost limits: a developer's change, else the built-in price (catalog.ts). */
export function priceOf(config: AiConfig, providerId: string, paidAllowed: boolean): (model: string) => ModelPrice | null {
  return (model) => resolvePrice(ownValue(changedPrices(config, providerId), model), builtInModels(providerId).find((m) => m.id === model), paidFor(config, providerId, paidAllowed));
}

/** The one training rule for chat (policy.ts trainingGate), used by the resolver and by the runtime's environment path. */
export function chatTrainingGate(candidate: ChainCandidate, config: AiConfig): "ok" | "warning" | "blocked" {
  return trainingGate({
    verdict: candidate.training ?? "unknown",
    decision: config.providers?.[candidate.id]?.promptTraining,
    answeringAtRelease: candidate.answeringAtRelease === true,
  });
}

function skipReason(candidate: ChainCandidate, input: { config: AiConfig; paidAllowed: boolean; purpose?: TextPurpose }): SkipReason | null {
  if (!providerOn(input.config, candidate.id)) return "off";
  if (candidate.missing.length > 0) return "not_configured";
  if (candidate.modelKnown === false) return "unknown_model";
  if (candidate.paid && !paidFor(input.config, candidate.id, input.paidAllowed)) return "needs_paid_use";
  if (input.purpose === "chat" && chatTrainingGate(candidate, input.config) === "blocked") return "trains_on_prompts";
  return null;
}
