import "server-only";

import { cache } from "react";

import type { TextPurpose } from "@sahan-sac/ai-core/models";

import { repos } from "@/lib/data";
import { getEnv } from "@/lib/env";
import { log } from "@/lib/log";

import { chooseRuntime, parseSaved, type AiRuntime, type SavedConfig, type SavedRead } from "./runtime-core";

export type { AiRuntime, RuntimeSource } from "./runtime-core";

// The AI runtime of this request: the providers for a purpose, the resolver's
// entries and skips, and the image providers. The newest saved version is read
// once per request (React cache); nothing is cached across requests, so a switch
// applies from the next request. The last configuration this instance read is
// the fallback when the read fails.

/** The last saved configuration this instance read. Per process, not shared. */
let lastKnown: SavedConfig | null = null;

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : "unknown";
}

/** The newest saved version as this request reads it (shared with loadAiRuntime). */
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

/** The chain for a purpose in this request. Call it freely: the read is shared within the request. */
export async function loadAiRuntime(purpose: TextPurpose): Promise<AiRuntime> {
  return chooseRuntime({ purpose, env: getEnv(), read: await readSavedConfig(), lastKnown });
}
