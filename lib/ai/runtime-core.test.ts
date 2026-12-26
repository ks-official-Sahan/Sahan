import assert from "node:assert/strict";
import { test } from "node:test";

import { aiConfigSchema } from "@sahan-sac/ai-core/config";
import { parseAiEnv } from "@sahan-sac/ai-core/env";
import { realProviders } from "@sahan-sac/ai-core/adapters";

import { answeredBy, chooseModels, chooseRuntime, parseSaved } from "./runtime-core";

const keys = {
  GEMINI_API_KEY: "k-gemini",
  GROQ_API_KEY: "k-groq",
  ANTHROPIC_API_KEY: "k-anthropic",
  NVIDIA_API_KEY: "k-nvidia",
};
const groups = (providers: readonly { group?: string }[]) => providers.map((p) => p.group);

test("nothing saved: today's providers, unchanged", () => {
  const env = parseAiEnv({ ...keys, AI_ALLOW_PAID: "true" });
  const runtime = chooseRuntime({ purpose: "chat", env, read: { kind: "empty" }, lastKnown: null });
  assert.equal(runtime.source, "environment");
  assert.deepEqual(groups(runtime.providers), groups(realProviders(env, "chat")));
  assert.deepEqual(runtime.providers.map((p) => p.name), realProviders(env, "chat").map((p) => p.name));
});

test("a saved row: the resolver's chain, with its skips", () => {
  const env = parseAiEnv(keys);
  const saved = parseSaved(3, { providers: { groq: { enabled: false } } })!;
  const runtime = chooseRuntime({ purpose: "chat", env, read: { kind: "saved", saved }, lastKnown: null });
  assert.equal(runtime.source, "saved");
  assert.equal(runtime.version, 3);
  assert.deepEqual(groups(runtime.providers), ["gemini", "nvidia"]);
  assert.deepEqual(runtime.skipped.find((s) => s.provider === "groq"), { provider: "groq", model: "openai/gpt-oss-20b", reason: "off" });
});

test("a saved 'everything off' leaves no providers and no image", () => {
  const env = parseAiEnv(keys);
  const saved = parseSaved(4, { providers: { gemini: { enabled: false }, groq: { enabled: false }, nvidia: { enabled: false } } })!;
  const runtime = chooseRuntime({ purpose: "blog", env, read: { kind: "saved", saved }, lastKnown: null });
  assert.deepEqual(runtime.providers, []);
  assert.equal(runtime.image, null);
});

test("an unreadable database uses the last configuration this instance read", () => {
  const env = parseAiEnv(keys);
  const lastKnown = parseSaved(2, { providers: { gemini: { enabled: false } } })!;
  const runtime = chooseRuntime({ purpose: "chat", env, read: { kind: "unreadable" }, lastKnown });
  assert.equal(runtime.source, "last_known");
  assert.deepEqual(groups(runtime.providers), ["groq", "nvidia"]);
});

test("unreadable with no last configuration: free environment providers only, never paid, even with AI_ALLOW_PAID", () => {
  const env = parseAiEnv({ ...keys, AI_ALLOW_PAID: "true" });
  const runtime = chooseRuntime({ purpose: "blog", env, read: { kind: "unreadable" }, lastKnown: null });
  assert.equal(runtime.source, "free_only");
  assert.equal(runtime.providers.some((p) => p.lastResort), false);
  assert.equal(groups(runtime.providers).includes("anthropic"), false);
  assert.deepEqual(groups(runtime.providers), ["gemini", "groq", "nvidia"]);
});

test("unreadable with no last configuration: OpenRouter refuses a paid model, even with OPENROUTER_ALLOW_PAID_MODELS", async () => {
  const env = parseAiEnv({ OPENROUTER_API_KEY: "k-openrouter", OPENROUTER_MODEL: "vendor/paid-model", OPENROUTER_ALLOW_PAID_MODELS: "true" });
  const runtime = chooseRuntime({ purpose: "blog", env, read: { kind: "unreadable" }, lastKnown: null, fetch: async () => new Response("{}", { status: 500 }) });
  const answer = await runtime.providers.find((p) => p.name === "openrouter")!.generate({ system: "s", user: "u" });
  assert.deepEqual(answer, { ok: false, errorClass: "paid_model_blocked", retryable: true });
});

test("a row that does not match the schema is not used", () => {
  assert.equal(parseSaved(5, { providers: { gemini: { enabled: "yes" } } }), null);
  assert.ok(aiConfigSchema.safeParse({}).success);
});

test("the saved switches come with the runtime; nothing saved has none", () => {
  const env = parseAiEnv(keys);
  const saved = parseSaved(5, { switches: { chatbot: false, blog: true } })!;
  const on = chooseRuntime({ purpose: "chat", env, read: { kind: "saved", saved }, lastKnown: null });
  assert.deepEqual(on.switches, { chatbot: false, blog: true });
  const none = chooseRuntime({ purpose: "chat", env, read: { kind: "empty" }, lastKnown: null });
  assert.deepEqual(none.switches, {});
});

test("a switch saved in the last known configuration is kept when the read fails", () => {
  const env = parseAiEnv(keys);
  const lastKnown = parseSaved(6, { switches: { blog: true } })!;
  const runtime = chooseRuntime({ purpose: "blog", env, read: { kind: "unreadable" }, lastKnown });
  assert.equal(runtime.source, "last_known");
  assert.deepEqual(runtime.switches, { blog: true });
  assert.deepEqual(chooseRuntime({ purpose: "blog", env, read: { kind: "unreadable" }, lastKnown: null }).switches, {});
});

const blogEnv = parseAiEnv(keys);
const geminiChoice = { provider: "groq", model: "openai/gpt-oss-120b" };
const emptyRead = { kind: "empty" } as const;

test("a chosen model goes first when nothing is saved and the environment decides", () => {
  const plain = chooseRuntime({ purpose: "blog", env: blogEnv, read: emptyRead, lastKnown: null });
  assert.equal("choice" in plain, false);
  const runtime = chooseRuntime({ purpose: "blog", env: blogEnv, read: emptyRead, lastKnown: null, first: geminiChoice });
  assert.deepEqual(runtime.choice, { ok: true, name: "groq/openai/gpt-oss-120b" });
  assert.equal(runtime.providers[0]!.name, "groq/openai/gpt-oss-120b");
  assert.equal(runtime.providers.filter((p) => p.group === "groq").length, 1);
  assert.equal(runtime.providers.length, plain.providers.length);
});

test("first: null is the same as no choice", () => {
  const plain = chooseRuntime({ purpose: "blog", env: blogEnv, read: emptyRead, lastKnown: null });
  const none = chooseRuntime({ purpose: "blog", env: blogEnv, read: emptyRead, lastKnown: null, first: null });
  assert.deepEqual(none.entries, plain.entries);
  assert.equal("choice" in none, false);
});

test("with the database unreadable a paid choice is refused, however the environment is set", () => {
  const env = parseAiEnv({ ...keys, AI_ALLOW_PAID: "true" });
  const first = { provider: "anthropic", model: "claude-sonnet-5-5" };
  const runtime = chooseRuntime({ purpose: "blog", env, read: { kind: "unreadable" }, lastKnown: null, first });
  assert.equal(runtime.choice?.ok, false);
  assert.equal(runtime.providers.some((p) => p.group === "anthropic"), false);
  assert.equal(chooseModels({ purpose: "blog", env, read: { kind: "unreadable" }, lastKnown: null }).some((m) => m.provider === "anthropic"), false);
  assert.equal(chooseModels({ purpose: "blog", env, read: emptyRead, lastKnown: null }).some((m) => m.provider === "anthropic"), true);
});

test("the list follows the saved switches", () => {
  const saved = parseSaved(7, { providers: { groq: { enabled: false } } })!;
  const list = chooseModels({ purpose: "blog", env: blogEnv, read: { kind: "saved", saved }, lastKnown: null });
  assert.equal(list.some((m) => m.provider === "groq"), false);
});

test("answeredBy names the model and says when the choice did not answer", () => {
  const result = { provider: "gemini/gemini-2.5-flash", model: "gemini-2.5-flash" };
  assert.deepEqual(answeredBy(undefined, result), { model: "gemini-2.5-flash", fallback: null });
  assert.deepEqual(answeredBy({ ok: true, name: result.provider }, result), { model: "gemini-2.5-flash", fallback: null });
  assert.deepEqual(answeredBy({ ok: true, name: "groq/x" }, result), { model: "gemini-2.5-flash", fallback: "failed" });
  const skip = { provider: "groq", model: "x", reason: "off" } as const;
  assert.deepEqual(answeredBy({ ok: false, skip }, { provider: "gemini" }), { model: "gemini", fallback: "unavailable" });
});

test("nothing saved, or unreadable: a provider at its default daily limit is skipped, with the reason", () => {
  const env = parseAiEnv(keys);
  const usage = { kind: "rows" as const, now: new Date("2026-12-26T10:00:00Z"), rows: [{ day: "2026-12-26", providerId: "groq", model: "openai/gpt-oss-20b", requests: 95, inputTokens: 1, outputTokens: 1, costMicros: 0, unpriced: 0 }] };
  for (const kind of ["empty", "unreadable"] as const) {
    const runtime = chooseRuntime({ purpose: "chat", env, read: { kind }, lastKnown: null, usage });
    assert.equal(groups(runtime.providers).includes("groq"), false);
    const skip = runtime.skipped.find((each) => each.provider === "groq");
    assert.equal(skip?.reason, "limit_reached");
    assert.match(skip?.detail ?? "", /95 requests used of 95 requests/);
  }
});
