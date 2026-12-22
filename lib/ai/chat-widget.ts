import "server-only";

import { cached } from "@/lib/cache/cached";
import { TAGS } from "@/lib/cache/tags";
import { repos } from "@/lib/data";
import { getEnv } from "@/lib/env";
import { log } from "@/lib/log";

import { guardedFetch } from "./credentials/address";
import { readCredentialedEnv } from "./credentials/server";
import { lastKnownConfig } from "./runtime";
import { chooseRuntime, parseSaved, type SavedRead } from "./runtime-core";

// Whether the public chat widget can answer. The public layout is prerendered,
// so this is a cached boolean (like getSetting): the loader returns nothing but
// true or false, and it throws when the database cannot be read, so an outage is
// never cached. The failure path answers without the database, from the last
// configuration this instance read, or free environment providers only.

const storedWidgetAnswer = cached(
  async (): Promise<boolean> => {
    const [row, credentialed] = await Promise.all([repos.aiConfig.latest(), readCredentialedEnv()]);
    const read: SavedRead = row ? readOf(row.version, row.config) : { kind: "empty" };
    return chooseRuntime({ purpose: "chat", env: credentialed.env, read, lastKnown: null, fetch: guardedFetch(credentialed.savedOrigins) }).providers.length > 0;
  },
  ["ai", "chat-widget"],
  { tags: [TAGS.aiAvailability] }
);

function readOf(version: number, config: unknown): SavedRead {
  const saved = parseSaved(version, config);
  return saved ? { kind: "saved", saved } : { kind: "unreadable" };
}

export async function chatWidgetAvailable(): Promise<boolean> {
  if (!getEnv().ENABLE_CHATBOT) return false;
  try {
    return await storedWidgetAnswer();
  } catch (error) {
    log.error("chat widget availability could not be read", { error: error instanceof Error ? error.name : "unknown" });
    return chooseRuntime({ purpose: "chat", env: getEnv(), read: { kind: "unreadable" }, lastKnown: lastKnownConfig() }).providers.length > 0;
  }
}
