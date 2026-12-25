import "server-only";

import { cache } from "react";

import type { AiConfig } from "@sahan-sac/ai-core/config";
import type { AiReserve } from "@sahan-sac/ai-core/providers";
import type { TextPurpose } from "@sahan-sac/ai-core/models";
import { chainFor, type ChainItem } from "@sahan-sac/ai-core/chain";
import { BUILTIN_ADAPTERS, type ModelChoice } from "@sahan-sac/ai-core/adapters";

import type { UsageInput, UsageRow } from "@sahan-sac/ai-core/limits";

import { TAGS } from "@/lib/cache/tags";
import { repos } from "@/lib/data";
import type { AiProviderModelsRow } from "@/lib/data/ai-provider-state";
import { log } from "@/lib/log";
import { kept } from "@/lib/neon/kept";
import { databaseResting } from "@/lib/neon/rest";

import { chooseModels, chooseRuntime, parseSaved, type AiRuntime, type SavedConfig, type SavedRead } from "./runtime-core";
import { usageForLimits } from "./limits-usage";
import { guardedFetch } from "./credentials/address";
import { credentialedEnvFrom, readCredentialedEnv } from "./credentials/server";
import type { CredentialedEnv, SavedRowInput } from "./credentials/runtime-env";
import { configForStrict, markStrict, strictLast, strictReserve } from "./strict/reserve";
import { after } from "next/server";

export type { AiRuntime, RuntimeSource } from "./runtime-core";

// The AI runtime: the providers for a purpose, the resolver's entries and skips,
// and the image providers, built from the newest saved version.
//
// Reads: React cache() shares the read within one React render (pages, layouts,
// Server Components). It does NOT dedupe across route handlers or Server Actions,
// so a route handler calls loadAiRuntime() once and passes that result on (see
// app/api/chat/route.ts). Nothing is cached across requests here, so a switch
// applies from the next request. The public chat widget uses its own cached
// boolean (lib/ai/chat-widget.ts).
//
// The last configuration this instance read is the fallback when a read fails.
//
// A visitor's question (`visitor: true`, the public chat route only) must not wake a
// resting database: its four reads go through saved copies (lib/neon/kept.ts). The
// admin and every other caller always read the database itself.

/** The last saved configuration this instance read. Per process, not shared. */
let lastKnown: SavedConfig | null = null;

/** The last saved configuration this instance read, or null. For the fallback only. */
export function lastKnownConfig(): SavedConfig | null {
  return lastKnown;
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : "unknown";
}

type ConfigRow = { version: number; config: unknown };

/** Never throws: a failure is `unreadable`. */
async function savedRead(load: () => Promise<ConfigRow | null>): Promise<SavedRead> {
  try {
    const row = await load();
    if (!row) return { kind: "empty" };
    const saved = parseSaved(row.version, row.config);
    if (!saved) {
      log.error("saved AI configuration does not match its schema", { version: row.version });
      return { kind: "unreadable" };
    }
    lastKnown = saved;
    return { kind: "saved", saved };
  } catch (error) {
    log.error("saved AI configuration could not be read", { error: errorName(error) });
    return { kind: "unreadable" };
  }
}

/** The newest saved version as this render reads it. Never throws: a failure is `unreadable`. */
export const readSavedConfig = cache((): Promise<SavedRead> => savedRead(() => repos.aiConfig.latest()));

/** What a visitor's reads use, so a test can pass fakes. */
export interface VisitorDeps {
  config: () => Promise<ConfigRow | null>;
  /** Sealed rows only: a copy never holds an opened value or a hint of one. */
  credentials: () => Promise<SavedRowInput[]>;
  usage: (fromDay: string, toDay: string) => Promise<UsageRow[]>;
  models: (providerIds: string[]) => Promise<Map<string, AiProviderModelsRow>>;
  /** lib/neon/kept.ts for the chat area: the database, or the saved copy while it rests or does not answer. */
  kept: <T>(name: string[], tags: string[], load: () => Promise<T>) => Promise<T>;
  resting: () => Promise<boolean>;
}

const visitorDeps: VisitorDeps = {
  // The row also holds its author's email, which no copy needs.
  config: async () => {
    const row = await repos.aiConfig.latest();
    return row && { version: row.version, config: row.config };
  },
  credentials: async () => (await repos.aiCredentials.list()).map(({ providerId, sealed }) => ({ providerId, sealed })),
  usage: (fromDay, toDay) => repos.aiActivity.usageBetween(fromDay, toDay),
  models: (providerIds) => repos.aiProviderState.modelsFor(providerIds),
  kept: (name, tags, load) => kept("chat", name, tags, load),
  resting: () => databaseResting("chat"),
};

/** Every saved AI setting purges this tag (lib/cache/plan.ts forAiAvailability), so a copy never outlives a change. */
const SETTINGS = [TAGS.aiAvailability];
/** Nothing purges these on a change, so they are read again in each new stretch of resting. */
const MOVING = [TAGS.aiAvailability, TAGS.neonRest];

/** The newest saved version for a visitor's question. Never throws. */
export function readVisitorConfig(deps: VisitorDeps = visitorDeps): Promise<SavedRead> {
  return savedRead(() => deps.kept(["ai", "config"], SETTINGS, deps.config));
}

/** The four reads behind a runtime. */
interface Reads {
  credentialed: () => Promise<CredentialedEnv>;
  config: () => Promise<SavedRead>;
  usage: (config: AiConfig) => Promise<UsageInput | null>;
  models: (providerIds: string[]) => Promise<Map<string, AiProviderModelsRow>>;
}

function visitorReads(deps: VisitorDeps): Reads {
  return {
    // The copy holds the rows as the database does, sealed; they are opened here, in memory, for this request.
    credentialed: async () =>
      credentialedEnvFrom(
        await deps.kept(["ai", "credentials"], SETTINGS, deps.credentials).catch((error: unknown) => {
          log.error("saved credentials could not be read", { error: errorName(error) });
          return null;
        }),
      ),
    config: () => readVisitorConfig(deps),
    // While the database rests the limits are checked against the day's first copy. It counts neither what was
    // used since nor the records waiting in the queue, so a provider can pass a usage limit by up to one day's
    // use. A new copy is read each UTC day. A limit that must never be passed is a strict limit (strict/reserve.ts).
    usage: (config) =>
      usageForLimits(config, { read: (fromDay, toDay) => deps.kept(["ai", "usage", toDay], MOVING, () => deps.usage(fromDay, toDay)), now: new Date() }),
    models: (providerIds) => deps.kept(["ai", "models", ...[...providerIds].sort()], MOVING, () => deps.models(providerIds)),
  };
}

const adminReads: Reads = {
  credentialed: readCredentialedEnv,
  config: readSavedConfig,
  usage: (config) => limitUsage(config),
  models: (providerIds) => repos.aiProviderState.modelsFor(providerIds),
};

/** The month's usage for the limits, read once per render (React cache), and only when a limit is set (limits-usage.ts). */
export const limitUsage = cache((config: AiConfig) => usageForLimits(config, { read: (from, to) => repos.aiActivity.usageBetween(from, to), now: new Date() }));

/** The cached live lists of these providers, in one read: the chain a purpose uses, where a model no built-in list names is checked against them. */
async function liveModelsFor(providerIds: readonly string[], reads: Reads): Promise<Map<string, { id: string; label: string }[]>> {
  const rows = await reads.models([...new Set(providerIds)]);
  return new Map([...rows].flatMap(([id, row]) => (row.models ? [[id, row.models] as const] : [])));
}

/** Everything the pure runtime needs, read for one request. `liveFor` picks the providers whose cached model lists matter. */
async function readRuntimeInput(purpose: TextPurpose, liveFor: (chain: ChainItem[] | null) => readonly string[], reads: Reads = adminReads) {
  const [credentialed, read] = await Promise.all([reads.credentialed(), reads.config()]);
  const config = read.kind === "saved" ? read.saved.config : read.kind === "unreadable" ? (lastKnownConfig()?.config ?? null) : null;
  const usage = config ? await reads.usage(config) : null;
  const ids = liveFor(config ? chainFor(config.chains, purpose).items : null);
  const live = ids.length ? await liveModelsFor(ids, reads) : undefined;
  return { config, input: { purpose, env: credentialed.env, read, lastKnown, fetch: guardedFetch(credentialed.savedOrigins), savedCredentialIds: credentialed.saved, usage, live } };
}

/** The models a writer may pick for one post (names and ids only). The runtime rechecks the pick. */
export async function loadModelChoices(purpose: TextPurpose): Promise<ModelChoice[]> {
  const { input } = await readRuntimeInput(purpose, () => BUILTIN_ADAPTERS.map((adapter) => adapter.id));
  return chooseModels(input);
}

/**
 * The runtime for a purpose. Call once per request and keep the result; inside a render, repeated calls share one read.
 * `first` is a model chosen for this request: rechecked, then put ahead of the chain (`choice` says which happened).
 * `visitor`: for the public chat route alone. Its reads use the saved copies while the database rests.
 */
export async function loadAiRuntime(
  purpose: TextPurpose,
  options: { first?: ChainItem | null; visitor?: boolean } = {},
  deps: VisitorDeps = visitorDeps,
): Promise<AiRuntime & { reserve: AiReserve }> {
  const first = options.first ?? null;
  const { config, input } = await readRuntimeInput(
    purpose,
    (chain) => [...(chain ?? []).map((item) => item.provider), ...(first ? [first.provider] : [])],
    options.visitor ? visitorReads(deps) : adminReads,
  );
  const runtime = chooseRuntime({ ...input, first });
  // Strict limits (ticket #152): the engine's reservation port, from the same configuration the chain was resolved with.
  const strict = configForStrict(config);
  // Settles run after the answer (after()); outside a request they run at once.
  const schedule = (task: () => Promise<unknown>) => {
    try {
      after(task);
    } catch {
      void task();
    }
  };
  const marked = markStrict(runtime.providers, strict);
  // A strict limit is counted in the database. While it rests, a visitor's question goes to the other providers
  // first, and wakes it only when just the strict-limited ones are left (strictLast).
  const providers = options.visitor && (await deps.resting()) ? strictLast(marked) : marked;
  return { ...runtime, providers, reserve: strictReserve({ config: strict, repo: repos.aiStrict, now: () => new Date(), schedule }) };
}
