import assert from "node:assert/strict";
import { test } from "node:test";

import { DEFAULT_TEXT_MODELS } from "@sahan-sac/ai-core/models";

import { parseEnv } from "@/lib/env";

import { firstTwo, purposeChains } from "./chain-overview";

test("firstTwo: the provider that answers now, and the one tried next", () => {
  assert.deepEqual(firstTwo([{ name: "gemini", model: "m1" }, { name: "nvidia" }, { name: "anthropic", model: "m3" }]), {
    now: { provider: "gemini", model: "m1" },
    next: { provider: "nvidia", model: null },
  });
});

test("firstTwo: an empty chain has nothing answering and nothing next", () => {
  assert.deepEqual(firstTwo([]), { now: null, next: null });
});

test("purposeChains reads today's chain: no key means an honest empty state", () => {
  const empty = purposeChains(parseEnv({}));
  assert.deepEqual(empty.map((chain) => [chain.purpose, chain.now, chain.next]), [
    ["blog", null, null],
    ["chat", null, null],
  ]);
});

test("purposeChains names the provider and its purpose model, never a key", () => {
  const [blog] = purposeChains(parseEnv({ GEMINI_API_KEY: "fake-key" }));
  assert.deepEqual(blog.now, { provider: "gemini", model: DEFAULT_TEXT_MODELS.blog.gemini });
  assert.equal(JSON.stringify(purposeChains(parseEnv({ GEMINI_API_KEY: "fake-key" }))).includes("fake-key"), false);
});
