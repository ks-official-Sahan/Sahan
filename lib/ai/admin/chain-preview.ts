import { resolveChain, type AiConfig, type SkipReason } from "@sahan-sac/ai-core/config";
import { candidatesFromChain, type ChainFacts, type ChainItem } from "@sahan-sac/ai-core/chain";
import type { TextPurpose } from "@sahan-sac/ai-core/models";

// Pure, no server-only: the chain editor (client) and the core save share it.
// Shows the order each purpose would use under a draft list, with the same resolver.

/** The resolver's order for each purpose under a draft list, as the review shows it (never a copy of the rules). */
export function previewChains(facts: ChainFacts, config: AiConfig, items: readonly ChainItem[]): Record<TextPurpose, ReturnType<typeof resolveChain>> {
  const candidates = candidatesFromChain(facts, items);
  return {
    blog: resolveChain({ candidates, config, paidAllowed: facts.paidAllowed, purpose: "blog" }),
    chat: resolveChain({ candidates, config, paidAllowed: facts.paidAllowed, purpose: "chat" }),
  };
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
