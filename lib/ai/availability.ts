import "server-only";

import * as core from "@sahan-sac/ai-core/availability";

import { getEnv, type AppEnv } from "@/lib/env";

import type { AiRuntime } from "./runtime";

// The app's AI feature switches. The rules live in @sahan-sac/ai-core: one pure
// function per switch, used by every caller (public widget, chat route, blog AI
// routes, admin pages, Overview). A saved switch decides; until one is saved,
// today's environment variable and stored settings decide. The *Available
// helpers take the runtime the caller already loaded, once per request.

/** @deprecated Environment only; the feature helpers below also count the saved switches. */
export const textAiConfigured = (env: AppEnv = getEnv()): boolean => core.textAiConfigured(env);
/** @deprecated Reads ENABLE_BLOG_AI only. Use blogAvailable. */
export const blogAiEnabled = (env: AppEnv = getEnv()): boolean => core.blogAiEnabled(env);
/** @deprecated Reads the environment only. Use blogAvailable and runtime.image. */
export const blogAiImagesEnabled = (env: AppEnv = getEnv()): boolean => core.blogAiImagesEnabled(env);
/** @deprecated Reads ENABLE_CHATBOT only. Use chatAvailable. */
export const chatbotEnabled = (env: AppEnv = getEnv()): boolean => core.chatbotEnabled(env);

/** The blog AI assistant: its switch and at least one blog provider. */
export function blogAvailable(runtime: AiRuntime, env: AppEnv = getEnv()): boolean {
  return core.blogSwitchOn(env, runtime.switches.blog) && runtime.providers.length > 0;
}

export function blogImagesAvailable(runtime: AiRuntime, env: AppEnv = getEnv()): boolean {
  return blogAvailable(runtime, env) && runtime.image !== null;
}

/** The chatbot's switch alone (with the stored settings it replaces), whether or not a provider can answer. */
export function chatSwitchedOn(runtime: AiRuntime, settings: core.ChatbotSettings, env: AppEnv = getEnv()): boolean {
  return core.chatbotSwitchOn(env, runtime.switches.chatbot, settings);
}

/** The chatbot: its switch (with the stored settings it replaces) and at least one chat provider. */
export function chatAvailable(runtime: AiRuntime, settings: core.ChatbotSettings, env: AppEnv = getEnv()): boolean {
  return chatSwitchedOn(runtime, settings, env) && runtime.providers.length > 0;
}
