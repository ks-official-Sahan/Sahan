import assert from "node:assert/strict";
import { test } from "node:test";

import { realProviders } from "@sahan-sac/ai-core/adapters";
import { parseAiEnv } from "@sahan-sac/ai-core/env";

import { chooseRuntime, type SavedRead } from "./runtime-core";

// Privacy: chat's training rule applies on every path, not only a saved configuration.
const keys = { GEMINI_API_KEY: "k-gemini", GROQ_API_KEY: "k-groq" };
const env = parseAiEnv(keys);
const empty: SavedRead = { kind: "empty" };

test("environment-only chat keeps its order and models, with a warning on each provider that may train", () => {
  const runtime = chooseRuntime({ purpose: "chat", env, read: empty, lastKnown: null, savedCredentialIds: new Set() });
  const today = realProviders(env, "chat");
  assert.deepEqual(runtime.providers.map((p) => p.name), today.map((p) => p.name));
  assert.deepEqual(runtime.entries.map((e) => [e.group, e.model, e.warning]), [
    ["gemini", today[0].model, "training_unreviewed"],
    ["groq", today[1].model, "training_unreviewed"],
  ]);
  assert.deepEqual(runtime.skipped, []);
});

test("a provider answering only through a saved credential is blocked for chat on a deploy with no saved configuration", () => {
  const runtime = chooseRuntime({ purpose: "chat", env, read: empty, lastKnown: null, savedCredentialIds: new Set(["gemini"]) });
  assert.equal(runtime.providers.some((p) => p.group === "gemini"), false);
  assert.deepEqual(runtime.skipped.map((s) => [s.provider, s.reason]), [["gemini", "trains_on_prompts"]]);
  assert.equal(runtime.entries.find((e) => e.group === "groq")?.warning, "training_unreviewed");
});

test("blog is not gated by training", () => {
  const runtime = chooseRuntime({ purpose: "blog", env, read: empty, lastKnown: null, savedCredentialIds: new Set(["gemini"]) });
  assert.equal(runtime.providers.some((p) => p.group === "gemini"), true);
});

test("the free-only fallback applies the same rule", () => {
  const runtime = chooseRuntime({ purpose: "chat", env, read: { kind: "unreadable" }, lastKnown: null, savedCredentialIds: new Set(["groq"]) });
  assert.equal(runtime.source, "free_only");
  assert.equal(runtime.providers.some((p) => p.group === "groq"), false);
});

