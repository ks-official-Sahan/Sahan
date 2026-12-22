import { z } from "zod";

import { isSafeModelId } from "./catalog";
import type { ChainCandidate, ChainEntry } from "./config";
import type { Effort, TextPurpose } from "./models";
import type { Verdict } from "./policy";

// The saved Main chain (ticket #140, spec 4.1): an ordered list of provider, model and
// effort. Pure: the app passes the facts about every provider (built-in and cached live
// models, configuration, paid use) as plain data, so the same rules run on the server
// (save, requests) and in the admin page (the preview). Chain entries are named
// `provider/model`; `group` stays the provider id.

export const CHAIN_MAX = 40;
const EFFORT = z.enum(["low", "medium", "high", "xhigh", "max"]);

export const chainItemSchema = z.object({
  provider: z.string().trim().min(1).max(40),
  model: z.string().min(1).max(120).refine(isSafeModelId, "unsafe model id"),
  effort: EFFORT.optional(),
});
export const mainChainSchema = z.array(chainItemSchema).min(1).max(CHAIN_MAX);
export type ChainItem = z.infer<typeof chainItemSchema>;

export interface ModelFact {
  id: string;
  label: string;
  /** Null when the efforts are unknown: no effort is accepted then. */
  efforts: readonly Effort[] | null;
  /** Built-in, in the cached live list, or the environment's model. */
  known: boolean;
  /** Costs money for this purpose (adapters.ts paid rule, per model). */
  paid: boolean;
  /** Already answering at release: no developer decision needed for chat (policy.ts trainingGate). */
  answeringAtRelease: boolean;
}

export interface ProviderFact {
  id: string;
  label: string;
  /** Environment variables still missing; empty means configured. Never values. */
  missing: readonly string[];
  training?: Verdict;
  models: ModelFact[];
}

export interface ChainFacts {
  /** The environment's paid setting (AI_ALLOW_PAID). */
  paidAllowed: boolean;
  providers: ProviderFact[];
}

export type ChainCheckError = "invalid" | "too_long" | "unknown_provider" | "unknown_model" | "effort_not_accepted" | "duplicate";
export type ChainCheck = { ok: true; items: ChainItem[] } | { ok: false; error: ChainCheckError };

/** Validates a draft against the facts: every entry must name a known model, an accepted effort, and appear once. */
export function checkChainItems(input: unknown, facts: ChainFacts): ChainCheck {
  const parsed = mainChainSchema.safeParse(input);
  if (!parsed.success) {
    const tooLong = Array.isArray(input) && input.length > CHAIN_MAX;
    return { ok: false, error: tooLong ? "too_long" : "invalid" };
  }
  const seen = new Set<string>();
  const items: ChainItem[] = [];
  for (const item of parsed.data) {
    const provider = facts.providers.find((each) => each.id === item.provider);
    if (!provider) return { ok: false, error: "unknown_provider" };
    const model = provider.models.find((each) => each.id === item.model && each.known);
    if (!model) return { ok: false, error: "unknown_model" };
    if (item.effort && !model.efforts?.includes(item.effort)) return { ok: false, error: "effort_not_accepted" };
    const key = `${item.provider}/${item.model}`;
    if (seen.has(key)) return { ok: false, error: "duplicate" };
    seen.add(key);
    items.push(item.effort ? { provider: item.provider, model: item.model, effort: item.effort } : { provider: item.provider, model: item.model });
  }
  return { ok: true, items };
}

/**
 * The candidates for a saved chain, in the saved order. A provider no longer in the
 * facts gets `missing: ["provider"]` (skipped as not configured); a model not in the
 * facts is `modelKnown: false` (skipped as unknown_model). An effort the model does not
 * accept is dropped, so it is never sent.
 */
export function candidatesFromChain(facts: ChainFacts, items: readonly ChainItem[]): ChainCandidate[] {
  return items.map((item) => {
    const provider = facts.providers.find((each) => each.id === item.provider);
    const model = provider?.models.find((each) => each.id === item.model);
    const name = `${item.provider}/${item.model}`;
    return {
      id: item.provider,
      name,
      model: item.model,
      missing: provider ? [...provider.missing] : ["provider"],
      paid: model?.paid ?? false,
      training: provider?.training,
      answeringAtRelease: model?.answeringAtRelease ?? false,
      effort: item.effort && model?.efforts?.includes(item.effort) ? item.effort : undefined,
      modelKnown: model?.known === true,
      fromChain: true,
    };
  });
}

/** Two saved chains are the same when they list the same entries in the same order; null means none saved. */
export function sameChain(a: readonly ChainItem[] | null, b: readonly ChainItem[] | null): boolean {
  if (a === null || b === null) return a === b;
  return a.length === b.length && a.every((item, i) => item.provider === b[i]!.provider && item.model === b[i]!.model && item.effort === b[i]!.effort);
}

/** Identity of an entry across lists: provider and model. */
export const chainKey = (entry: { group: string; model: string | null }): string => `${entry.group}/${entry.model ?? ""}`;

/** The paid entries of `after` that are not running in `running`: each name once, sorted. Confirmed before a save. */
export function startingPaid(running: ReadonlyArray<{ group: string; model: string | null }>, after: readonly ChainEntry[]): string[] {
  const now = new Set(running.map(chainKey));
  return [...new Set(after.filter((entry) => entry.paid && !now.has(chainKey(entry))).map((entry) => entry.name))].sort();
}

// Which chain a purpose uses (spec 4.1, ticket #141). Pure: the resolver, the save preview and
// Overview all call it. `follow` is the purpose's choice; its `custom` list survives a switch back.
export const purposeChainSchema = z.object({ follow: z.enum(["main", "default", "custom"]), custom: mainChainSchema.optional() });
export type PurposeChain = z.infer<typeof purposeChainSchema>;
export type ChainPurposes = Partial<Record<"blog" | "chat", PurposeChain>>;

/** A purpose's chain: its custom list when it follows custom, else the saved Main when it follows Main (default: Main), else Default (items null). */
export function chainFor(chains: { main?: readonly ChainItem[]; purposes?: ChainPurposes } | undefined, purpose: TextPurpose): { source: "custom" | "main" | "default"; items: ChainItem[] | null } {
  const choice = chains?.purposes?.[purpose as "blog" | "chat"];
  const follow = choice?.follow ?? "main";
  if (follow === "custom" && choice?.custom) return { source: "custom", items: [...choice.custom] };
  if (follow !== "default" && chains?.main) return { source: "main", items: [...chains.main] };
  return { source: "default", items: null };
}

/** Two purpose choices are the same when they pick the same chain and keep the same custom list. */
export function samePurposeChain(a: PurposeChain | undefined, b: PurposeChain | undefined): boolean {
  if (!a || !b) return a === b;
  return a.follow === b.follow && sameChain(a.custom ?? null, b.custom ?? null);
}
