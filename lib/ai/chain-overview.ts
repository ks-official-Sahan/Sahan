import "server-only";

import { realProviders } from "@sahan-sac/ai-core/providers";
import type { TextPurpose } from "@sahan-sac/ai-core/models";

import { getEnv, type AppEnv } from "@/lib/env";

// What the AI overview shows: the providers that answer each purpose now, from
// the same realProviders() call the requests use. Names and models only, never
// a key, so this is safe to hand to the page.

export const AI_PURPOSES: readonly TextPurpose[] = ["blog", "chat"];

export interface ChainStep {
  provider: string;
  model: string | null;
}

export interface PurposeChain {
  purpose: TextPurpose;
  /** The provider that answers first. Null when no provider is configured. */
  now: ChainStep | null;
  /** The provider tried if the first one fails. */
  next: ChainStep | null;
}

/** The first two steps of a provider chain. */
export function firstTwo(providers: ReadonlyArray<{ name: string; model?: string }>): Pick<PurposeChain, "now" | "next"> {
  const step = (provider: { name: string; model?: string } | undefined): ChainStep | null =>
    provider ? { provider: provider.name, model: provider.model ?? null } : null;
  return { now: step(providers[0]), next: step(providers[1]) };
}

export function purposeChains(env: AppEnv = getEnv()): PurposeChain[] {
  return AI_PURPOSES.map((purpose) => ({ purpose, ...firstTwo(realProviders(env, purpose)) }));
}
