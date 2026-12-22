import { resolveChain, type AiConfig, type ChainEntry, type ChainSkip, type SkipReason } from "@sahan-sac/ai-core/config";
import { candidatesFromChain, chainFor, sameChain, samePurposeChain, type ChainFacts, type ChainItem } from "@sahan-sac/ai-core/chain";
import type { TextPurpose } from "@sahan-sac/ai-core/models";

// Pure, no server-only: the chain editor (client) and the core save (server) share it.
// Every order shown or saved comes from the same chain choice (chainFor) and resolver.

export const PURPOSES: readonly TextPurpose[] = ["blog", "chat"];

/** The chain parts a super admin edits: the Main list and each purpose's choice (ticket #141). */
export type ChainScope = "main" | "blog" | "chat";
export type ChainsConfig = NonNullable<AiConfig["chains"]>;

/** The configuration with these chain parts in place. Other settings, and chain parts not given, stay as they were. */
export function withChains(config: AiConfig, draft: ChainsConfig): AiConfig {
  const main = draft.main ?? config.chains?.main;
  const purposes = { ...config.chains?.purposes, ...draft.purposes };
  const chains: ChainsConfig = { ...config.chains, ...(main ? { main } : {}), ...(Object.keys(purposes).length ? { purposes } : {}) };
  return { ...config, chains };
}

/** The scopes whose saved part would change under `next`. Empty means nothing to write. */
export function changedScopes(saved: ChainsConfig | undefined, next: ChainsConfig): ChainScope[] {
  const scopes: ChainScope[] = [];
  if (!sameChain(saved?.main ?? null, next.main ?? null)) scopes.push("main");
  if (!samePurposeChain(saved?.purposes?.blog, next.purposes?.blog)) scopes.push("blog");
  if (!samePurposeChain(saved?.purposes?.chat, next.purposes?.chat)) scopes.push("chat");
  return scopes;
}

/** The audit path a scope writes. Paths only, never values. */
export const SCOPE_PATH: Record<ChainScope, string> = { main: "chains.main", blog: "chains.purposes.blog", chat: "chains.purposes.chat" };

/**
 * The order each purpose runs under a draft configuration: its chosen list through the resolver,
 * or `defaults` (the Default chain, computed by the server without the chain parts) when it follows Default.
 */
export function purposeOrder(facts: ChainFacts, config: AiConfig, defaults: Record<TextPurpose, ChainEntry[]>): Record<TextPurpose, ChainEntry[]> {
  return {
    blog: orderFor(facts, config, "blog", defaults),
    chat: orderFor(facts, config, "chat", defaults),
  };
}

function orderFor(facts: ChainFacts, config: AiConfig, purpose: TextPurpose, defaults: Record<TextPurpose, ChainEntry[]>): ChainEntry[] {
  const chosen = chainFor(config.chains, purpose).items;
  return chosen ? resolveChain({ candidates: candidatesFromChain(facts, chosen), config, paidAllowed: facts.paidAllowed, purpose }).entries : defaults[purpose];
}

/** The skipped entries of one list, for the rows of its editor. */
export function listSkips(facts: ChainFacts, config: AiConfig, items: readonly ChainItem[], purpose: TextPurpose): ChainSkip[] {
  return resolveChain({ candidates: candidatesFromChain(facts, items), config, paidAllowed: facts.paidAllowed, purpose }).skipped;
}

/** Words for each skip reason, shared by Overview, Providers and Chains. */
export const SKIP_REASON_TEXT: Record<SkipReason, string> = {
  off: "Switched off",
  not_configured: "Not configured",
  unknown_model: "Model not offered now",
  needs_paid_use: "Paid use is not allowed",
  trains_on_prompts: "Waiting for a developer to allow prompt training",
  limit_reached: "Usage limit reached",
};
