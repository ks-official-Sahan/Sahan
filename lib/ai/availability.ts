import "server-only";

import * as core from "@sahan-sac/ai-core/availability";

import { getEnv, type AppEnv } from "@/lib/env";

import { loadAiRuntime } from "./runtime";

// The app's AI feature switches, bound to its parsed env so pages and routes
// can call them with no arguments. The rules live in @sahan-sac/ai-core.
// The sync helpers read the environment only (what keys are set). Screens and
// routes use the *Available helpers, which ask this request's runtime: a
// switched-off or unconfigured provider makes the feature unavailable.

export const textAiConfigured = (env: AppEnv = getEnv()): boolean => core.textAiConfigured(env);
export const blogAiEnabled = (env: AppEnv = getEnv()): boolean => core.blogAiEnabled(env);
export const blogAiImagesEnabled = (env: AppEnv = getEnv()): boolean => core.blogAiImagesEnabled(env);
export const chatbotEnabled = (env: AppEnv = getEnv()): boolean => core.chatbotEnabled(env);

export async function blogAiAvailable(env: AppEnv = getEnv()): Promise<boolean> {
  return env.ENABLE_BLOG_AI && (await loadAiRuntime("blog")).providers.length > 0;
}

export async function blogAiImagesAvailable(env: AppEnv = getEnv()): Promise<boolean> {
  return (await blogAiAvailable(env)) && (await loadAiRuntime("blog")).image !== null;
}

export async function chatbotAvailable(env: AppEnv = getEnv()): Promise<boolean> {
  return env.ENABLE_CHATBOT && (await loadAiRuntime("chat")).providers.length > 0;
}
