import "server-only";

import { audit } from "@/lib/admin/audit";
import { SUPER_ROLE } from "@/lib/auth/permissions";
import { repos, withTx, type Repos } from "@/lib/data";
import { log } from "@/lib/log";
import { chatbotPrivacySchema, type ChatbotPrivacySetting } from "@/lib/settings/schema";
import { conversationCutoff, startDeletionText, WORDING_LIVE_TEXT } from "./privacy-text";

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

export type PrivacyActor = { id: string; email: string; role: string };
export type PrivacyChange = { ok: true; changed: boolean } | { ok: false; error: "not_developer" | "typed_mismatch" | "not_live" | "count_changed"; count?: number };

type WithTx = typeof withTx;

// Read, write and audit in one serializable transaction: a start racing a clear
// fails instead of writing the cleared approval back.
function change(
  actor: PrivacyActor,
  action: string,
  next: (before: ChatbotPrivacySetting) => ChatbotPrivacySetting | Extract<PrivacyChange, { ok: false }> | null,
  tx: WithTx
): Promise<PrivacyChange> {
  return tx(
    async (client): Promise<PrivacyChange> => {
      const before = await readChatbotPrivacy(client);
      const after = next(before);
      if (after === null) return { ok: true, changed: false };
      if ("ok" in after) return after;
      await client.settings.upsert(PRIVACY_KEY, chatbotPrivacySchema.parse(after), actor.id);
      await audit({ action, actor, entityType: "Setting", entityId: PRIVACY_KEY, before, after }, client);
      return { ok: true, changed: true };
    },
    { isolationLevel: "Serializable" }
  );
}

// The role itself, not a permission: roles can be granted permissions, never this.
const isDeveloper = (actor: PrivacyActor) => actor.role === SUPER_ROLE;

/** Records that the new /privacy wording is live. Deletion still needs startDeletion. */
export async function recordWordingLive(actor: PrivacyActor, typed: string, tx: WithTx = withTx, now = new Date()): Promise<PrivacyChange> {
  if (!isDeveloper(actor)) return { ok: false, error: "not_developer" };
  if (typed.trim() !== WORDING_LIVE_TEXT) return { ok: false, error: "typed_mismatch" };
  return change(
    actor,
    "chatbot.privacy.recorded",
    (before) => (before.wordingLiveAt ? null : { wordingLiveAt: now.toISOString(), deletionStartedAt: null }),
    tx
  );
}

/** Starts deletion. The typed text names the number of conversations, counted again here. */
export async function startDeletion(
  actor: PrivacyActor,
  typed: string,
  client: Pick<Repos, "chat"> = repos,
  tx: WithTx = withTx,
  now = new Date()
): Promise<PrivacyChange> {
  if (!isDeveloper(actor)) return { ok: false, error: "not_developer" };
  const count = await client.chat.countExpired(conversationCutoff(now.getTime()));
  if (typed.trim() !== startDeletionText(count)) return { ok: false, error: "count_changed", count };
  return change(
    actor,
    "chatbot.retention.started",
    (before) => {
      if (!before.wordingLiveAt) return { ok: false, error: "not_live" };
      return before.deletionStartedAt ? null : { ...before, deletionStartedAt: now.toISOString() };
    },
    tx
  );
}

/** Clears the record: deletion and both AI uses stop. Starting again needs both confirmations again. */
export async function clearWordingLive(actor: PrivacyActor, tx: WithTx = withTx): Promise<PrivacyChange> {
  if (!isDeveloper(actor)) return { ok: false, error: "not_developer" };
  return change(actor, "chatbot.privacy.cleared", () => ({ wordingLiveAt: null, deletionStartedAt: null }), tx);
}
