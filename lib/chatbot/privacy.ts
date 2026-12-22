import "server-only";

import { repos, type Repos } from "@/lib/data";
import { log } from "@/lib/log";
import { chatbotPrivacySchema, type ChatbotPrivacySetting } from "@/lib/settings/schema";

// The chatbot's privacy approval (#178). Until a developer records that the new
// /privacy wording is live, conversation deletion, the weekly Draft answers job and
// AI-written lead drafts are all off. Read straight from the database, never from
// the settings cache, so clearing the record takes effect at once.

export const PRIVACY_KEY = "chatbot.privacy" as const;

type SettingsReader = Pick<Repos, "settings">;

/** The record. Missing or invalid reads as not approved; throws when the database fails. */
export async function readChatbotPrivacy(client: SettingsReader = repos): Promise<ChatbotPrivacySetting> {
  const row = await client.settings.find(PRIVACY_KEY);
  const parsed = chatbotPrivacySchema.safeParse(row?.value ?? {});
  return parsed.success ? parsed.data : chatbotPrivacySchema.parse({});
}

/**
 * Whether the two AI uses of visitors' words (the weekly Draft answers job and
 * AI-written lead drafts) are allowed. Ask before switching one on and again
 * before each run. A failed read means no.
 */
export async function chatbotAiUsesAllowed(client: SettingsReader = repos): Promise<boolean> {
  try {
    return (await readChatbotPrivacy(client)).wordingLiveAt !== null;
  } catch (error) {
    log.error("chatbot privacy record could not be read, AI uses stay off", { error: error instanceof Error ? error.name : "unknown" });
    return false;
  }
}
