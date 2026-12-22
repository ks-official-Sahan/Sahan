import { chainPlan } from "./adapters";
import type { SavedSwitches } from "./config";
import type { AiEnv } from "./env";
import { imageConfigFromEnv } from "./image";
import type { TextPurpose } from "./models";

// Which AI features can run, from the environment alone. A feature is on only
// when its switch is on and a provider for it is configured, so a UI never
// offers something every request would refuse.

/**
 * At least one text provider can answer for the purpose (both when omitted):
 * configured, in AI_PROVIDER_ORDER when one is set, and paid ones only with
 * AI_ALLOW_PAID (./adapters).
 */
export function textAiConfigured(env: AiEnv, purpose?: TextPurpose): boolean {
  if (purpose) return chainPlan(env, purpose).length > 0;
  return chainPlan(env, "blog").length > 0 || chainPlan(env, "chat").length > 0;
}

/** The chatbot settings that stay in the database (Settings > Chatbot before #146). */
export interface ChatbotSettings {
  featureChatbotEnabled: boolean;
  chatbotConfigEnabled: boolean;
}

/**
 * The chatbot switch. A saved switch decides. Until one is saved, today's
 * combination decides: ENABLE_CHATBOT and both stored settings. Callers add a
 * text provider check (textAiConfigured) on top; a switch never implies one.
 */
export function chatbotSwitchOn(env: Pick<AiEnv, "ENABLE_CHATBOT">, saved: boolean | undefined, settings: ChatbotSettings): boolean {
  if (saved !== undefined) return saved;
  return env.ENABLE_CHATBOT && settings.featureChatbotEnabled && settings.chatbotConfigEnabled;
}

/** The blog AI switch. A saved switch decides; until then ENABLE_BLOG_AI (off by default). */
export function blogSwitchOn(env: Pick<AiEnv, "ENABLE_BLOG_AI">, saved: boolean | undefined): boolean {
  return saved ?? env.ENABLE_BLOG_AI;
}

/**
 * Switch variables that are set but no longer do anything, because a saved
 * switch replaces them. Names only: the Overview lists them for removal.
 */
export function retiredSwitchVariables(source: Record<string, string | undefined>, saved: SavedSwitches): string[] {
  const isSet = (name: string) => (source[name] ?? "").trim() !== "";
  return [
    ...(saved.chatbot !== undefined && isSet("ENABLE_CHATBOT") ? ["ENABLE_CHATBOT"] : []),
    ...(saved.blog !== undefined && isSet("ENABLE_BLOG_AI") ? ["ENABLE_BLOG_AI"] : []),
  ];
}

/**
 * @deprecated Reads ENABLE_BLOG_AI only, ignoring the saved switch. The app
 * uses blogSwitchOn with the saved switches (lib/ai/availability.ts).
 */
export function blogAiEnabled(env: AiEnv): boolean {
  return env.ENABLE_BLOG_AI && textAiConfigured(env, "blog");
}

/** Blog AI images (featured and inline): blog AI plus at least one image provider. */
export function blogAiImagesEnabled(env: AiEnv): boolean {
  return blogAiEnabled(env) && imageConfigFromEnv(env) !== null;
}

/**
 * @deprecated Reads ENABLE_CHATBOT only, ignoring the saved switch and the
 * stored settings. The app uses chatbotSwitchOn (lib/ai/availability.ts).
 */
export function chatbotEnabled(env: AiEnv): boolean {
  return env.ENABLE_CHATBOT && textAiConfigured(env, "chat");
}
