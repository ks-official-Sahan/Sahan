import "server-only";

import { cache } from "react";

import type { AiConfig } from "@sahan-sac/ai-core/config";
import type { AiReserve } from "@sahan-sac/ai-core/providers";
import type { TextPurpose } from "@sahan-sac/ai-core/models";
import { chainFor } from "@sahan-sac/ai-core/chain";

import { repos } from "@/lib/data";
import { log } from "@/lib/log";

import { chooseRuntime, parseSaved, type AiRuntime, type SavedConfig, type SavedRead } from "./runtime-core";
import { usageForLimits } from "./limits-usage";
import { guardedFetch } from "./credentials/address";
import { readCredentialedEnv } from "./credentials/server";
import { configForStrict, markStrict, strictReserve } from "./strict/reserve";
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

/** The last saved configuration this instance read. Per process, not shared. */
let lastKnown: SavedConfig | null = null;

/** The last saved configuration this instance read, or null. For the fallback only. */
export function lastKnownConfig(): SavedConfig | null {
  return lastKnown;
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : "unknown";
}

/** The newest saved version as this render reads it. Never throws: a failure is `unreadable`. */
export const readSavedConfig = cache(async (): Promise<SavedRead> => {
  try {
    const row = await repos.aiConfig.latest();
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
});

/** The month's usage for the limits, read once per render (React cache), and only when a limit is set (limits-usage.ts). */
export const limitUsage = cache((config: AiConfig) => usageForLimits(config, { read: (from, to) => repos.aiActivity.usageBetween(from, to), now: new Date() }));

/** The cached live lists of these providers, in one read: the chain a purpose uses, where a model no built-in list names is checked against them. */
async function liveModelsFor(providerIds: readonly string[]): Promise<Map<string, { id: string; label: string }[]>> {
  const rows = await repos.aiProviderState.modelsFor([...new Set(providerIds)]);
  return new Map([...rows].flatMap(([id, row]) => (row.models ? [[id, row.models] as const] : [])));
}

/** The runtime for a purpose. Call once per request and keep the result; inside a render, repeated calls share one read. */
export async function loadAiRuntime(purpose: TextPurpose): Promise<AiRuntime & { reserve: AiReserve }> {
  const [credentialed, read] = await Promise.all([readCredentialedEnv(), readSavedConfig()]);
  const config = read.kind === "saved" ? read.saved.config : read.kind === "unreadable" ? (lastKnownConfig()?.config ?? null) : null;
  const usage = config ? await limitUsage(config) : null;
  const chosen = config ? chainFor(config.chains, purpose).items : null;
  const live = chosen ? await liveModelsFor(chosen.map((item) => item.provider)) : undefined;
  const runtime = chooseRuntime({ purpose, env: credentialed.env, read, lastKnown, fetch: guardedFetch(credentialed.savedOrigins), savedCredentialIds: credentialed.saved, usage, live });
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
  return { ...runtime, providers: markStrict(runtime.providers, strict), reserve: strictReserve({ config: strict, repo: repos.aiStrict, now: () => new Date(), schedule }) };
}
