import "server-only";

import * as core from "@sahan-sac/ai-core/availability";

import { getEnv, type AppEnv } from "@/lib/env";

import type { AiRuntime } from "./runtime";

// The app's AI feature switches, bound to its parsed env so pages and routes
// can call them with no arguments. The rules live in @sahan-sac/ai-core. The
// sync helpers read the environment only (which keys are set). The *Available
// helpers take the runtime the caller already loaded, once per request, so a
// switched-off or unconfigured provider makes the feature unavailable.

export const textAiConfigured = (env: AppEnv = getEnv()): boolean => core.textAiConfigured(env);
export const blogAiEnabled = (env: AppEnv = getEnv()): boolean => core.blogAiEnabled(env);
export const blogAiImagesEnabled = (env: AppEnv = getEnv()): boolean => core.blogAiImagesEnabled(env);
export const chatbotEnabled = (env: AppEnv = getEnv()): boolean => core.chatbotEnabled(env);

export function blogAvailable(runtime: AiRuntime, env: AppEnv = getEnv()): boolean {
  return env.ENABLE_BLOG_AI && runtime.providers.length > 0;
}

export function blogImagesAvailable(runtime: AiRuntime, env: AppEnv = getEnv()): boolean {
  return blogAvailable(runtime, env) && runtime.image !== null;
}

export function chatAvailable(runtime: AiRuntime, env: AppEnv = getEnv()): boolean {
  return env.ENABLE_CHATBOT && runtime.providers.length > 0;
}
