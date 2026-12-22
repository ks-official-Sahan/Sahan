import "server-only";

import { audit } from "@/lib/admin/audit";
import { chatbotAiUsesAllowed, readChatbotPrivacy, type PrivacyActor } from "@/lib/chatbot/privacy";
import { repos, withTx, type Repos } from "@/lib/data";
import { log } from "@/lib/log";
import { chatbotAiUsesSchema, type ChatbotAiUsesSetting } from "@/lib/settings/schema";

// The switches of the two AI uses of visitors' words (#180). Both start off. A
// switch counts only for the privacy approval it was saved under, so clearing
// that record and recording it again leaves both off until someone switches them on.

export const AI_USES_KEY = "chatbot.aiUses" as const;
export type ChatbotAiUse = "weeklyDrafts" | "leadDrafts";

type SettingsReader = Pick<Repos, "settings">;

async function readCurrent(client: SettingsReader, approval: string): Promise<ChatbotAiUsesSetting> {
  const parsed = chatbotAiUsesSchema.safeParse((await client.settings.find(AI_USES_KEY))?.value ?? {});
  return parsed.success && parsed.data.approval === approval ? parsed.data : { weeklyDrafts: false, leadDrafts: false, approval };
}

/** Both switches as they count now. Anything unreadable or not approved is off. */
export async function aiUsesNow(client: SettingsReader = repos): Promise<Record<ChatbotAiUse, boolean> & { allowed: boolean }> {
  const off = { weeklyDrafts: false, leadDrafts: false, allowed: false };
  if (!(await chatbotAiUsesAllowed(client))) return off;
  try {
    const { wordingLiveAt } = await readChatbotPrivacy(client);
    if (!wordingLiveAt) return off;
    const { weeklyDrafts, leadDrafts } = await readCurrent(client, wordingLiveAt);
    return { weeklyDrafts, leadDrafts, allowed: true };
  } catch (error) {
    log.error("chatbot AI switches could not be read, AI uses stay off", { error: error instanceof Error ? error.name : "unknown" });
    return off;
  }
}

/** Saves one switch with its audit row. Serializable: switching on while the approval is cleared fails. */
export async function setAiUse(actor: PrivacyActor, use: ChatbotAiUse, enabled: boolean, tx: typeof withTx = withTx): Promise<{ ok: boolean }> {
  return tx(
    async (client) => {
      const wordingLiveAt = (await chatbotAiUsesAllowed(client)) ? (await readChatbotPrivacy(client)).wordingLiveAt : null;
      // Without the approval both are off already, so only switching on is refused.
      if (!wordingLiveAt) return { ok: !enabled };
      const before = await readCurrent(client, wordingLiveAt);
      if (before[use] === enabled) return { ok: true };
      const after = { ...before, [use]: enabled };
      await client.settings.upsert(AI_USES_KEY, after, actor.id);
      await audit({ action: "chatbot.ai_use.changed", actor, entityType: "Setting", entityId: AI_USES_KEY, before, after }, client);
      return { ok: true };
    },
    { isolationLevel: "Serializable" }
  );
}
