import "server-only";

import { chatbotSwitchOn, type ChatbotSettings } from "@sahan-sac/ai-core/availability";

import { cached } from "@/lib/cache/cached";
import { TAGS } from "@/lib/cache/tags";
import { repos } from "@/lib/data";
import { isBuildWithoutDb } from "@/lib/db/state";
import { getEnv } from "@/lib/env";
import { log } from "@/lib/log";

import { guardedFetch } from "./credentials/address";
import { readCredentialedEnv } from "./credentials/server";
import { loadChatbotSettings } from "./chatbot-settings";
import { lastKnownConfig } from "./runtime";
import { chooseRuntime, parseSaved, type SavedRead } from "./runtime-core";

// Whether the public chat widget shows: the chatbot is switched on. Without a
// provider it still shows, and /api/chat answers with the contact options (#169).
// The public layout is prerendered,
// so this is a cached boolean (like getSetting): the loader returns nothing but
// true or false, and it throws when the database cannot be read, so an outage is
// never cached. It is tagged with the settings tag too, because the stored
// chatbot settings decide until the chatbot switch is saved. The failure path
// answers without the database: the last configuration this instance read, the
// environment's switch and free environment providers only.

const storedWidgetAnswer = cached(
  async (): Promise<boolean> => {
    const [row, settings, credentialed] = await Promise.all([repos.aiConfig.latest(), loadChatbotSettings(), readCredentialedEnv()]);
    const read: SavedRead = row ? readOf(row.version, row.config) : { kind: "empty" };
    const runtime = chooseRuntime({ purpose: "chat", env: credentialed.env, read, lastKnown: null, fetch: guardedFetch(credentialed.savedOrigins) });
    return chatbotSwitchOn(getEnv(), runtime.switches.chatbot, settings);
  },
  ["ai", "chat-widget"],
  { tags: [TAGS.aiAvailability, TAGS.settings] }
);

function readOf(version: number, config: unknown): SavedRead {
  const saved = parseSaved(version, config);
  return saved ? { kind: "saved", saved } : { kind: "unreadable" };
}

/** Both stored settings at their defaults (on): the environment decides when they cannot be read. */
const DEFAULT_SETTINGS: ChatbotSettings = { featureChatbotEnabled: true, chatbotConfigEnabled: true };

export async function chatWidgetAvailable(): Promise<boolean> {
  if (isBuildWithoutDb()) return answerWithoutDb();
  try {
    return await storedWidgetAnswer();
  } catch (error) {
    log.error("chat widget availability could not be read", { error: error instanceof Error ? error.name : "unknown" });
    return answerWithoutDb();
  }
}

function answerWithoutDb(): boolean {
  const runtime = chooseRuntime({ purpose: "chat", env: getEnv(), read: { kind: "unreadable" }, lastKnown: lastKnownConfig() });
  return chatbotSwitchOn(getEnv(), runtime.switches.chatbot, DEFAULT_SETTINGS);
}
