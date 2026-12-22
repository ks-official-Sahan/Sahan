import "server-only";

import { realProviders } from "@sahan-sac/ai-core/providers";
import type { ChainEntry, ChainSkip, SkipReason } from "@sahan-sac/ai-core/config";
import type { TextPurpose } from "@sahan-sac/ai-core/models";

import { getEnv, type AppEnv } from "@/lib/env";

import { loadAiRuntime, type RuntimeSource } from "./runtime";

// What the AI overview shows: the providers that answer each purpose now, from
// the same runtime the requests use (lib/ai/runtime). Names and models only, never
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

/** Words for each skip reason, shared by Overview and the Providers page. */
export const SKIP_REASON_TEXT: Record<SkipReason, string> = {
  off: "Switched off",
  not_configured: "Not configured",
  needs_paid_use: "Paid use is not allowed",
  trains_on_prompts: "Waiting for a developer to allow prompt training",
  unknown_model: "Model not offered now",
  limit_reached: "Usage limit reached",
};

export interface OverviewChain extends PurposeChain {
  entries: ChainEntry[];
  skipped: ChainSkip[];
  /** Where the chain came from: the saved configuration (with its version), the environment, or the fallback. */
  source: RuntimeSource;
  version: number | null;
}

/** What Overview shows: the chain each request in this request would use, the same resolver result the requests use. */
export async function overviewChains(): Promise<OverviewChain[]> {
  return Promise.all(
    AI_PURPOSES.map(async (purpose) => {
      const runtime = await loadAiRuntime(purpose);
      return { purpose, ...firstTwo(runtime.providers), entries: runtime.entries, skipped: runtime.skipped, source: runtime.source, version: runtime.version };
    })
  );
}
