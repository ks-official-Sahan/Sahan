import { aiConfigSchema, chatTrainingGate, limitStop, type AiConfig, type ChainEntry, type ChainSkip, type SavedSwitches } from "@sahan-sac/ai-core/config";
import { imageConfigFromEnv, type ImageConfig } from "@sahan-sac/ai-core/image";
import { BUILTIN_ADAPTERS, chainCandidates, choosableModels, realProviders, resolvedProviders, withFirst, type ChoiceInput, type ChoiceResult, type ModelChoice } from "@sahan-sac/ai-core/adapters";
import type { ChainItem } from "@sahan-sac/ai-core/chain";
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
  /** Set only when a model was chosen for this request: in front, or refused and why. */
  choice?: ChoiceResult;
}

/** Parses a stored row; null when it does not match the schema. */
export function parseSaved(version: number, value: unknown): SavedConfig | null {
  const parsed = aiConfigSchema.safeParse(value);
  return parsed.success ? { version, config: parsed.data } : null;
}

interface RuntimeInput {
  purpose: TextPurpose;
  env: AiEnv;
  read: SavedRead;
  lastKnown: SavedConfig | null;
  fetch?: typeof fetch;
  savedCredentialIds?: ReadonlySet<string>;
  usage?: UsageInput | null;
  /** Cached live model lists of the providers in a saved Main chain (ticket #140) or of a chosen model (#153). */
  live?: ReadonlyMap<string, readonly { id: string; label: string }[]>;
}

/** The configuration and environment a request runs under. With no read and no memory of one, paid use is forced off. */
function basisFor(input: RuntimeInput): { saved: SavedConfig | null; env: AiEnv } {
  const saved = input.read.kind === "empty" ? null : input.read.kind === "saved" ? input.read.saved : input.lastKnown;
  const freeOnly = input.read.kind === "unreadable" && !saved;
  return { saved, env: freeOnly ? { ...input.env, AI_ALLOW_PAID: false, OPENROUTER_ALLOW_PAID_MODELS: false } : input.env };
}

function choiceInput(input: RuntimeInput): ChoiceInput {
  const { saved, env } = basisFor(input);
  return { env, purpose: input.purpose, config: saved?.config ?? {}, savedCredentialIds: input.savedCredentialIds, usage: input.usage ?? undefined, live: input.live };
}

/** The models a writer may pick for one post: the same resolver and basis the runtime rechecks a choice with. */
export function chooseModels(input: RuntimeInput): ModelChoice[] {
  return choosableModels(choiceInput(input));
}

/** Which model answered, and whether that is a fallback from the chosen one. */
export function answeredBy(choice: ChoiceResult | undefined, result: { provider: string; model?: string }): { model: string; fallback: null | "unavailable" | "failed" } {
  const fallback = !choice ? null : !choice.ok ? "unavailable" : choice.name === result.provider ? null : "failed";
  return { model: result.model ?? result.provider, fallback };
}

export function chooseRuntime(input: RuntimeInput & { first?: ChainItem | null }): AiRuntime {
  const runtime = chainRuntime(input);
  return input.first ? withFirst(choiceInput(input), runtime, input.first, input.fetch) : runtime;
}

function chainRuntime(input: RuntimeInput): AiRuntime {
  const { purpose, read, fetch, savedCredentialIds, usage, live } = input;
  // Without a saved configuration the built-in rules still hold: prompt training, and the default daily limits.
  const gate = (env: AiEnv) => gateLimits(gateChat(purpose, env, realProviders(env, purpose, fetch), savedCredentialIds), usage);
  const { saved, env } = basisFor(input);
  if (read.kind === "empty") {
    const gated = gate(env);
    return { source: "environment", version: null, providers: gated.providers, entries: describe(gated.providers, gated.warned), skipped: gated.skipped, image: imageConfigFromEnv(env), switches: {} };
  }
  if (saved) {
    const { providers, entries, skipped } = resolvedProviders(env, purpose, saved.config, fetch, undefined, savedCredentialIds, usage ?? undefined, live);
    return {
      source: read.kind === "saved" ? "saved" : "last_known",
      version: saved.version,
      providers,
      entries,
      skipped,
      image: imageConfigFromEnv(env, saved.config, usage ?? undefined),
      switches: saved.config.switches ?? {},
    };
  }
  const gated = gate(env);
  return { source: "free_only", version: null, providers: gated.providers, entries: describe(gated.providers, gated.warned), skipped: gated.skipped, image: imageConfigFromEnv(env), switches: {} };
}

// Without a saved configuration, chat still applies the training rule (privacy, ticket #139): the same gate
// as the resolver (chatTrainingGate), with no saved decisions. Order and models are not changed; a blocked
// provider is dropped and listed as skipped, a warned one keeps running. Other purposes pass through.
function gateChat(
  purpose: TextPurpose,
  env: AiEnv,
  providers: AiProvider[],
  savedCredentialIds: ReadonlySet<string> | undefined,
): { providers: AiProvider[]; skipped: ChainSkip[]; warned: Set<string> } {
  const warned = new Set<string>();
  if (purpose !== "chat") return { providers, skipped: [], warned };
  const candidates = new Map(chainCandidates(env, purpose, BUILTIN_ADAPTERS, savedCredentialIds).map((candidate) => [candidate.id, candidate]));
  const kept: AiProvider[] = [];
  const skipped: ChainSkip[] = [];
  for (const provider of providers) {
    const id = provider.group ?? provider.name;
    const candidate = candidates.get(id);
    const gate = candidate ? chatTrainingGate(candidate, {}) : "blocked";
    if (gate === "blocked") {
      skipped.push({ provider: id, model: provider.model ?? null, reason: "trains_on_prompts" });
      continue;
    }
    if (gate === "warning") warned.add(id);
    kept.push(provider);
  }
  return { providers: kept, skipped, warned };
}

/** Drops each provider whose default daily limit is reached (resolveChain does this for a saved configuration). */
function gateLimits<T extends { providers: AiProvider[]; skipped: ChainSkip[] }>(gated: T, usage: UsageInput | null | undefined): T {
  if (!usage) return gated;
  const skipped = [...gated.skipped];
  const providers = gated.providers.filter((provider) => {
    const id = provider.group ?? provider.name;
    const model = provider.model ?? null;
    const detail = limitStop({ providerId: id, model, paid: provider.lastResort === true, config: {}, usage });
    if (detail) skipped.push({ provider: id, model, reason: "limit_reached", detail });
    return !detail;
  });
  return { ...gated, providers, skipped };
}

function describe(providers: readonly AiProvider[], warned: ReadonlySet<string>): ChainEntry[] {
  return providers.map((provider) => {
    const group = provider.group ?? provider.name;
    return { name: provider.name, group, model: provider.model ?? null, ...(warned.has(group) ? { warning: "training_unreviewed" as const } : {}) };
  });
}
