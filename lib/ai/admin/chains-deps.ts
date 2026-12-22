import "server-only";

import { BUILTIN_ADAPTERS, chainFacts, resolvedProviders } from "@sahan-sac/ai-core/adapters";
import type { AiConfig, ChainEntry } from "@sahan-sac/ai-core/config";
import type { ChainFacts } from "@sahan-sac/ai-core/chain";
import type { TextPurpose } from "@sahan-sac/ai-core/models";

import { repos } from "@/lib/data";
import { usageForLimits } from "@/lib/ai/limits-usage";
import { readCredentialedEnv } from "@/lib/ai/credentials/server";

import type { ChainSaveDeps } from "./chains";
import { providerSwitchDeps } from "./providers-deps";

// The real dependencies of saveMainChain (lib/ai/admin/chains.ts). Live model lists come
// from the cache (ai_provider_state) in one read; no provider is called from here.

async function liveLists(): Promise<Map<string, { id: string; label: string }[]>> {
  const rows = await repos.aiProviderState.modelsFor(BUILTIN_ADAPTERS.map((adapter) => adapter.id));
  return new Map([...rows].flatMap(([id, row]) => (row.models ? [[id, row.models] as const] : [])));
}

/** Facts for both purposes, merged per provider (a model's id is the same across purposes). */
export async function factsNow(): Promise<ChainFacts> {
  const { env, saved } = await readCredentialedEnv();
  const live = await liveLists();
  const [blog, chat] = [chainFacts(env, "blog", live, BUILTIN_ADAPTERS, saved), chainFacts(env, "chat", live, BUILTIN_ADAPTERS, saved)];
  const providers = blog.providers.map((provider) => {
    const other = chat.providers.find((each) => each.id === provider.id);
    const seen = new Set(provider.models.map((model) => model.id));
    return { ...provider, models: [...provider.models, ...(other?.models ?? []).filter((model) => !seen.has(model.id))] };
  });
  return { paidAllowed: blog.paidAllowed, providers };
}

export const chainSaveDeps: ChainSaveDeps = {
  requireStepUp: providerSwitchDeps.requireStepUp,
  read: providerSwitchDeps.read,
  save: providerSwitchDeps.save,
  facts: factsNow,
  resolve: async (config: AiConfig, purpose: TextPurpose): Promise<ChainEntry[]> => {
    const { env, saved } = await readCredentialedEnv();
    const live = await liveLists();
    const usage = await usageForLimits(config, { read: (from, to) => repos.aiActivity.usageBetween(from, to), now: new Date() });
    return resolvedProviders(env, purpose, config, undefined, undefined, saved, usage ?? undefined, live).entries;
  },
};
