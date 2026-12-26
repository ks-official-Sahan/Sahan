import assert from "node:assert/strict";
import { test } from "node:test";

import { PAID_TEXT_MODELS, resolvedProviders } from "./adapters";
import { aiConfigSchema } from "./config";
import { parseAiEnv } from "./env";
import { imageConfigFromEnv } from "./image";

const env = parseAiEnv({ GEMINI_API_KEY: "k-gemini", ANTHROPIC_API_KEY: "k-anthropic", GROQ_API_KEY: "k-groq" });

test("an environment-only paid grant to Claude keeps the environment chain (no saved value)", () => {
  const paidEnv = parseAiEnv({ GEMINI_API_KEY: "k-gemini", ANTHROPIC_API_KEY: "k-anthropic", AI_ALLOW_PAID: "true" });
  const { providers } = resolvedProviders(paidEnv, "blog", aiConfigSchema.parse({ providers: { groq: { enabled: true } } }));
  assert.deepEqual(providers.map((p) => p.group), ["gemini", "anthropic"]);
  assert.equal(providers[1].model, PAID_TEXT_MODELS.anthropic.blog);
  assert.equal(providers[1].effort, undefined);
});

test("a developer's paid grant to Claude puts it first for blog with Opus 5.6 at medium effort", () => {
  const { providers } = resolvedProviders(env, "blog", aiConfigSchema.parse({ providers: { anthropic: { paidUse: true } } }));
  assert.equal(providers[0].group, "anthropic");
  assert.equal(providers[0].model, "claude-opus-5-6");
  assert.equal(providers[0].effort, "medium");
  assert.equal(providers[0].lastResort, false);
});

test("a developer's paid grant to Claude sets Haiku 5.5 at low effort for chat, after the free provider", () => {
  const { providers } = resolvedProviders(env, "chat", aiConfigSchema.parse({ providers: { anthropic: { paidUse: true, promptTraining: true } } }));
  assert.deepEqual(providers.map((p) => p.group), ["gemini", "groq", "anthropic"]);
  const claudeChat = providers.find((p) => p.group === "anthropic")!;
  assert.equal(claudeChat.model, "claude-haiku-5-5");
  assert.equal(claudeChat.effort, "low");
  assert.equal(claudeChat.lastResort, true);
});

test("a saved paid grant for Gemini images is per provider; without it the environment decides", () => {
  const paidEnv = parseAiEnv({ GEMINI_API_KEY: "k-gemini", AI_ALLOW_PAID: "true" });
  assert.equal(imageConfigFromEnv(parseAiEnv({ GEMINI_API_KEY: "k-gemini" }), aiConfigSchema.parse({ providers: { gemini: { paidUse: true } } }))?.gemini !== undefined, true);
  assert.equal(imageConfigFromEnv(paidEnv, aiConfigSchema.parse({ providers: { gemini: { paidUse: false } } })), null);
  assert.equal(imageConfigFromEnv(parseAiEnv({ GEMINI_API_KEY: "k-gemini" })), null);
});

test("a provider configured by a saved credential starts blocked for chat; the environment one answers with a warning", () => {
  const config = aiConfigSchema.parse({});
  const fromSaved = resolvedProviders(env, "chat", config, undefined, undefined, new Set(["gemini"]));
  assert.equal(fromSaved.skipped.find((s) => s.provider === "gemini")?.reason, "trains_on_prompts");
  const fromEnv = resolvedProviders(env, "chat", config);
  assert.equal(fromEnv.entries.find((e) => e.group === "gemini")?.warning, "training_unreviewed");
});

test("a saved paid-use answer for OpenRouter wins over OPENROUTER_ALLOW_PAID_MODELS, both ways", async () => {
  const blockedBy = async (flag: string, paidUse?: boolean) => {
    const env = parseAiEnv({ OPENROUTER_API_KEY: "k-openrouter", OPENROUTER_MODEL: "vendor/paid-model", OPENROUTER_ALLOW_PAID_MODELS: flag });
    const config = aiConfigSchema.parse(paidUse === undefined ? {} : { providers: { openrouter: { paidUse } } });
    const { providers } = resolvedProviders(env, "blog", config, async () => new Response("{}", { status: 401 }));
    const outcome = await providers.find((p) => p.group === "openrouter")!.generate({ system: "s", user: "u" } as never, {} as never);
    return !outcome.ok && outcome.errorClass === "paid_model_blocked";
  };
  assert.equal(await blockedBy("true"), false, "no saved answer: the environment allows it");
  assert.equal(await blockedBy("false"), true, "no saved answer: the environment refuses it");
  assert.equal(await blockedBy("true", false), true, "the panel refuses it");
  assert.equal(await blockedBy("false", true), false, "the panel allows it");
});
