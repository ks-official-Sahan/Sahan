// Which model each AI provider uses, per purpose, and which providers may run
// at all. Pure: no env access, no network (callers pass the parsed env), so
// it is unit tested directly.
//
// Cost policy: free by default. Every default below was verified on
// 2026-09-26 to run on free tiers (Gemini API free key, OpenRouter ":free"
// models, NVIDIA's free developer API). Vertex AI bills pay-as-you-go, and
// Gemini's image models have no free quota (HTTP 429, limit 0), so those only
// join a chain when AI_ALLOW_PAID is set.
//
// Precedence for every model: the purpose-specific variable (BLOG_*, CHAT_*,
// IMAGE_*), then the older provider-wide variable (GEMINI_MODEL, ...), then
// the default here.

export type TextPurpose = "blog" | "chat";

export interface TextModels {
  gemini: string;
  openrouter: string;
  nvidia: string;
  vertex: string;
}

export interface ImageModels {
  nvidia: string;
  gemini: string;
  vertex: string;
}

/**
 * Verified 2026-09-26 on free keys: gemini-2.5-flash 1.8 s valid JSON,
 * gemini-3.1-flash-lite 1.6 s, nemotron-3-super-120b 5-7 s on both OpenRouter
 * (":free") and NVIDIA; the older defaults (deepseek-v4.1-flash on NVIDIA,
 * nemotron-3.5-lightning on OpenRouter) timed out or took 8 s+.
 */
export const DEFAULT_TEXT_MODELS: Record<TextPurpose, TextModels> = {
  // Long structured JSON: a full flash model, not lite.
  blog: {
    gemini: "gemini-2.5-flash",
    openrouter: "nvidia/nemotron-3-super-120b-a12b:free",
    nvidia: "nvidia/nemotron-3-super-120b-a12b",
    vertex: "gemini-2.5-flash",
  },
  // Short, latency-sensitive replies: the fastest free model first.
  chat: {
    gemini: "gemini-3.1-flash-lite",
    openrouter: "nvidia/nemotron-3-super-120b-a12b:free",
    nvidia: "nvidia/nemotron-3-super-120b-a12b",
    vertex: "gemini-2.5-flash",
  },
};

/** FLUX.1-dev on NVIDIA's free API: 1344x768 in about 6 s (verified 2026-09-26). The Gemini ones are paid-only. */
export const DEFAULT_IMAGE_MODELS: ImageModels = {
  nvidia: "black-forest-labs/flux.1-dev",
  gemini: "gemini-3.1-flash-image",
  vertex: "gemini-3.1-flash-image",
};

/** The subset of the parsed env this module reads. */
export interface ModelEnv {
  AI_ALLOW_PAID?: boolean;
  GOOGLE_CLIENT_EMAIL?: string;
  GOOGLE_PRIVATE_KEY?: string;
  GOOGLE_CLOUD_PROJECT?: string;
  GEMINI_MODEL?: string;
  OPENROUTER_MODEL?: string;
  NVIDIA_MODEL?: string;
  VERTEX_MODEL?: string;
  IMAGEN_MODEL?: string;
  BLOG_GEMINI_MODEL?: string;
  BLOG_OPENROUTER_MODEL?: string;
  BLOG_NVIDIA_MODEL?: string;
  BLOG_VERTEX_MODEL?: string;
  CHAT_GEMINI_MODEL?: string;
  CHAT_OPENROUTER_MODEL?: string;
  CHAT_NVIDIA_MODEL?: string;
  CHAT_VERTEX_MODEL?: string;
  IMAGE_NVIDIA_MODEL?: string;
  IMAGE_GEMINI_MODEL?: string;
  IMAGE_VERTEX_MODEL?: string;
}

const pick = (...values: Array<string | undefined>): string => values.find((value) => value && value.trim())!.trim();

export function textModels(env: ModelEnv, purpose: TextPurpose): TextModels {
  const defaults = DEFAULT_TEXT_MODELS[purpose];
  const own = purpose === "blog"
    ? { gemini: env.BLOG_GEMINI_MODEL, openrouter: env.BLOG_OPENROUTER_MODEL, nvidia: env.BLOG_NVIDIA_MODEL, vertex: env.BLOG_VERTEX_MODEL }
    : { gemini: env.CHAT_GEMINI_MODEL, openrouter: env.CHAT_OPENROUTER_MODEL, nvidia: env.CHAT_NVIDIA_MODEL, vertex: env.CHAT_VERTEX_MODEL };
  return {
    gemini: pick(own.gemini, env.GEMINI_MODEL, defaults.gemini),
    openrouter: pick(own.openrouter, env.OPENROUTER_MODEL, defaults.openrouter),
    nvidia: pick(own.nvidia, env.NVIDIA_MODEL, defaults.nvidia),
    vertex: pick(own.vertex, env.VERTEX_MODEL, defaults.vertex),
  };
}

export function imageModels(env: ModelEnv): ImageModels {
  return {
    nvidia: pick(env.IMAGE_NVIDIA_MODEL, DEFAULT_IMAGE_MODELS.nvidia),
    gemini: pick(env.IMAGE_GEMINI_MODEL, DEFAULT_IMAGE_MODELS.gemini),
    vertex: pick(env.IMAGE_VERTEX_MODEL, env.IMAGEN_MODEL, DEFAULT_IMAGE_MODELS.vertex),
  };
}

/** How much thinking a model is asked for; only Claude takes it today (other providers: #140). */
export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

const ALL_EFFORTS: readonly Effort[] = ["low", "medium", "high", "xhigh", "max"];
const NO_XHIGH: readonly Effort[] = ["low", "medium", "high", "max"];

/**
 * Claude models and the effort levels each accepts. A model not listed, or a
 * level it does not accept, gets no effort at all: it is dropped, never sent.
 */
export const CLAUDE_EFFORTS: Readonly<Record<string, readonly Effort[]>> = {
  "claude-fable-5-2": ALL_EFFORTS,
  "claude-fable-5-1": ALL_EFFORTS,
  "claude-fable-5": ALL_EFFORTS,
  "claude-opus-5-6": ALL_EFFORTS,
  "claude-opus-5-5": ALL_EFFORTS,
  "claude-opus-5": ALL_EFFORTS,
  "claude-opus-4-8": ALL_EFFORTS,
  "claude-opus-4-7": ALL_EFFORTS,
  "claude-opus-4-6": NO_XHIGH,
  "claude-sonnet-5-6": ALL_EFFORTS,
  "claude-sonnet-5-5": ALL_EFFORTS,
  "claude-sonnet-5": ALL_EFFORTS,
  "claude-sonnet-4-6": NO_XHIGH,
  "claude-haiku-5-5": ALL_EFFORTS,
};

/** Tokens added to the caller's max_tokens so thinking does not use up the answer's room. */
export const CLAUDE_HEADROOM: Readonly<Record<Effort, number>> = { low: 1000, medium: 4000, high: 12000, xhigh: 24000, max: 32000 };

/** The effort to send for this model, or undefined when the model does not accept it. */
export function claudeEffortFor(model: string, effort: Effort | undefined): Effort | undefined {
  return effort && CLAUDE_EFFORTS[model]?.includes(effort) ? effort : undefined;
}

/** Opus and Sonnet get the server-side refusal fallback when they run with an effort. */
export const claudeRefusalFallback = (model: string): boolean => /^claude-(opus|sonnet)-/.test(model);

/** Paid providers (Vertex, Gemini image) join a chain only when this is true. */
export const paidAllowed = (env: ModelEnv): boolean => env.AI_ALLOW_PAID === true;

/** The Vertex service account is complete. Vertex still only runs with AI_ALLOW_PAID. */
export function vertexConfigured(env: ModelEnv): boolean {
  return Boolean(env.GOOGLE_CLIENT_EMAIL && env.GOOGLE_PRIVATE_KEY && env.GOOGLE_CLOUD_PROJECT);
}

/**
 * Gemini's thinking control differs by generation: 2.x takes a token budget
 * (0 = off), 3.x rejects `thinkingBudget` with HTTP 400 and takes a level.
 * Short replies get no thinking at all (it would eat a small output cap and
 * return empty text); long structured output gets a little.
 */
export function thinkingConfigFor(model: string, maxOutputTokens: number): Record<string, unknown> {
  const long = maxOutputTokens >= 2000;
  if (/^gemini-[3-9]/.test(model)) {
    return { thinkingLevel: long ? "low" : /flash/.test(model) ? "minimal" : "low" };
  }
  return { thinkingBudget: long ? Math.min(800, Math.floor(maxOutputTokens / 5)) : 0 };
}

/** Models known to read a picture, per provider. Anything not listed counts as text only, so it never describes an image it was not shown. */
const IMAGE_INPUT: Readonly<Record<string, RegExp>> = {
  gemini: /^gemini-/,
  vertex: /^gemini-/,
  anthropic: /^claude-/,
  "anthropic-2": /^claude-/,
  openai: /^gpt-(?:4o|4\.1|5)/,
};

/** Whether this chain entry can be sent an image. `group` is the provider id the resolved chain carries. */
export function acceptsImages(provider: { group?: string; model?: string }): boolean {
  return Boolean(provider.group && provider.model && IMAGE_INPUT[provider.group]?.test(provider.model));
}
