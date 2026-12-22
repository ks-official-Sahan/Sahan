import assert from "node:assert/strict";
import { test } from "node:test";

import { parseAiEnv } from "@sahan-sac/ai-core/env";

import { chooseRuntime, parseSaved } from "./runtime-core";

// A reached limit reaches the runtime's skips, and the chain moves on to the next provider.
test("a saved provider limit reached: the provider is skipped with limit_reached and the rest answer", () => {
  const env = parseAiEnv({ GEMINI_API_KEY: "k-gemini", GROQ_API_KEY: "k-groq" });
  const saved = parseSaved(4, { limits: { providers: { gemini: { daily: { requests: 1 } } } } })!;
  const usage = {
    kind: "rows" as const,
    now: new Date("2026-12-22T10:00:00Z"),
    rows: [{ day: "2026-12-22", providerId: "gemini", model: "gemini-2.5-flash", requests: 1, inputTokens: 0, outputTokens: 0 }],
  };
  const runtime = chooseRuntime({ purpose: "chat", env, read: { kind: "saved", saved }, lastKnown: null, usage });
  assert.equal(runtime.skipped.find((s) => s.provider === "gemini")?.reason, "limit_reached");
  assert.deepEqual(runtime.providers.map((p) => p.group), ["groq"]);
  assert.equal(runtime.version, 4);
});

test("no usage passed: the saved limits are not applied (nothing was read)", () => {
  const env = parseAiEnv({ GEMINI_API_KEY: "k-gemini" });
  const saved = parseSaved(4, { limits: { providers: { gemini: { daily: { requests: 1 } } } } })!;
  const runtime = chooseRuntime({ purpose: "chat", env, read: { kind: "saved", saved }, lastKnown: null, usage: null });
  assert.deepEqual(runtime.providers.map((p) => p.group), ["gemini"]);
});
