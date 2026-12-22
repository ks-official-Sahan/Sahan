import { aiConfigSchema, type AiConfig, type ChainEntry, type ChainSkip, type SavedSwitches } from "@sahan-sac/ai-core/config";
import { imageConfigFromEnv, type ImageConfig } from "@sahan-sac/ai-core/image";
import { realProviders, resolvedProviders } from "@sahan-sac/ai-core/adapters";
import type { AiProvider } from "@sahan-sac/ai-core/providers";
import type { AiEnv } from "@sahan-sac/ai-core/env";
import type { TextPurpose } from "@sahan-sac/ai-core/models";
import type { UsageInput } from "@sahan-sac/ai-core/limits";

// Which providers answer a request, from what the database said. Pure: the
// read is passed in, so every case is tested with fakes (lib/ai/runtime.ts
// does the read and calls this).
//   - empty read (nothing saved): today's realProviders, unchanged
//   - saved configuration: the resolver
//   - read failed, or the row does not match the schema: the last configuration
//     this instance read, else free environment providers only (never paid)

export type SavedRead = { kind: "empty" } | { kind: "saved"; saved: SavedConfig } | { kind: "unreadable" };
export interface SavedConfig {
  version: number;
  config: AiConfig;
}

export type RuntimeSource = "environment" | "saved" | "last_known" | "free_only";

export interface AiRuntime {
  source: RuntimeSource;
  /** The saved version in use; null when the environment decides. */
  version: number | null;
  providers: AiProvider[];
  entries: ChainEntry[];
  skipped: ChainSkip[];
  image: ImageConfig | null;
  /** The saved chatbot and blog switches (lib/ai/availability.ts decides with them). Empty when nothing is saved. */
  switches: SavedSwitches;
}

/** Parses a stored row; null when it does not match the schema. */
export function parseSaved(version: number, value: unknown): SavedConfig | null {
  const parsed = aiConfigSchema.safeParse(value);
  return parsed.success ? { version, config: parsed.data } : null;
}

export function chooseRuntime(input: { purpose: TextPurpose; env: AiEnv; read: SavedRead; lastKnown: SavedConfig | null; fetch?: typeof fetch; savedCredentialIds?: ReadonlySet<string>; usage?: UsageInput | null }): AiRuntime {
  const { purpose, env, read, fetch, savedCredentialIds, usage } = input;
  if (read.kind === "empty") {
    const providers = realProviders(env, purpose, fetch);
    return { source: "environment", version: null, providers, entries: describe(providers), skipped: [], image: imageConfigFromEnv(env), switches: {} };
  }
  const saved = read.kind === "saved" ? read.saved : input.lastKnown;
  if (saved) {
    const { providers, entries, skipped } = resolvedProviders(env, purpose, saved.config, fetch, undefined, savedCredentialIds, usage ?? undefined);
    return {
      source: read.kind === "saved" ? "saved" : "last_known",
      version: saved.version,
      providers,
      entries,
      skipped,
      image: imageConfigFromEnv(env, saved.config),
      switches: saved.config.switches ?? {},
    };
  }
  const free: AiEnv = { ...env, AI_ALLOW_PAID: false };
  const providers = realProviders(free, purpose, fetch);
  return { source: "free_only", version: null, providers, entries: describe(providers), skipped: [], image: imageConfigFromEnv(free), switches: {} };
}

function describe(providers: readonly AiProvider[]): ChainEntry[] {
  return providers.map((provider) => ({ name: provider.name, group: provider.group ?? provider.name, model: provider.model ?? null }));
}
