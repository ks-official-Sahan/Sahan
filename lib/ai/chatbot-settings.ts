import "server-only";

import type { ChatbotSettings } from "@sahan-sac/ai-core/availability";

import { getSetting } from "@/lib/settings/service";

// The two stored chatbot settings that the chatbot switch replaces until it is
// saved (Settings used to hold them). Cached through getSetting.

export async function loadChatbotSettings(): Promise<ChatbotSettings> {
  const [features, config] = await Promise.all([getSetting("features"), getSetting("chatbot.config")]);
  return { featureChatbotEnabled: features.chatbotEnabled, chatbotConfigEnabled: config.enabled };
}
