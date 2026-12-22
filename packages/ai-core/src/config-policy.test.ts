import assert from "node:assert/strict";
import { test } from "node:test";

import { resolveChain, type AiConfig, type ChainCandidate } from "./config";

const claude = (over: Partial<ChainCandidate> = {}): ChainCandidate => ({
  id: "anthropic", paid: true, missing: [], name: "anthropic", model: "env-model", training: "no", answeringAtRelease: false, ...over,
});
const gemini: ChainCandidate = { id: "gemini", paid: false, missing: [], name: "gemini", model: "g", training: "may", answeringAtRelease: true };
const cloudflare: ChainCandidate = { id: "cloudflare", paid: false, missing: [], name: "cloudflare", model: "c", training: "no", answeringAtRelease: false };
const newcomer: ChainCandidate = { id: "future", paid: false, missing: [], name: "future", model: "f", training: "may", answeringAtRelease: false };

test("paid use granted to Claude in the admin panel overrides an environment that says no", () => {
  const config = { providers: { anthropic: { paidUse: true } } };
  const { entries } = resolveChain({ candidates: [gemini, claude()], config, paidAllowed: false, purpose: "chat" });
  assert.equal(entries.some((e) => e.group === "anthropic"), true);
});

test("paid use denied in the admin panel overrides an environment that says yes", () => {
  const config = { providers: { anthropic: { paidUse: false } } };
  const { skipped } = resolveChain({ candidates: [claude()], config, paidAllowed: true, purpose: "chat" });
  assert.deepEqual(skipped, [{ provider: "anthropic", model: "env-model", reason: "needs_paid_use" }]);
});

test("a granted Claude is first for blog with the blog model and effort, marked promoted", () => {
  const config = { providers: { anthropic: { paidUse: true } } };
  const { entries } = resolveChain({ candidates: [gemini, claude()], config, paidAllowed: false, purpose: "blog" });
  assert.deepEqual(entries[0], { name: "anthropic", group: "anthropic", model: "claude-opus-5-6", effort: "medium", promoted: true });
  assert.deepEqual(entries.map((e) => e.group), ["anthropic", "gemini"]);
});

test("a granted Claude follows the free providers for chat with the chat model and effort", () => {
  const config = { providers: { anthropic: { paidUse: true, promptTraining: true } } };
  const { entries } = resolveChain({ candidates: [claude(), gemini], config, paidAllowed: false, purpose: "chat" });
  assert.deepEqual(entries.map((e) => e.group), ["gemini", "anthropic"]);
  assert.deepEqual(entries[1], { name: "anthropic", group: "anthropic", model: "claude-haiku-5-5", effort: "low" });
});

test("an environment-only grant keeps today's models and place", () => {
  const { entries } = resolveChain({ candidates: [claude({ answeringAtRelease: true }), gemini], config: {}, paidAllowed: true, purpose: "blog" });
  assert.deepEqual(entries.map((e) => e.group), ["gemini", "anthropic"]);
  assert.equal(entries[1].model, "env-model");
  assert.equal(entries[1].effort, undefined);
});

test("a provider added after release that may train is blocked for chat", () => {
  const { entries, skipped } = resolveChain({ candidates: [newcomer], config: {}, paidAllowed: false, purpose: "chat" });
  assert.equal(entries.length, 0);
  assert.deepEqual(skipped, [{ provider: "future", model: "f", reason: "trains_on_prompts" }]);
});

test("a provider already answering from the environment runs with a warning until a developer decides", () => {
  const { entries } = resolveChain({ candidates: [gemini], config: {}, paidAllowed: false, purpose: "chat" });
  assert.deepEqual(entries, [{ name: "gemini", group: "gemini", model: "g", warning: "training_unreviewed" }]);
});

test("a provider answering only through a saved credential starts blocked for chat", () => {
  const saved = { ...gemini, answeringAtRelease: false };
  const { entries, skipped } = resolveChain({ candidates: [saved], config: {}, paidAllowed: false, purpose: "chat" });
  assert.equal(entries.length, 0);
  assert.equal(skipped[0].reason, "trains_on_prompts");
});

test("a paid provider granted only in the admin panel (environment paid off) starts blocked for chat", () => {
  const granted = claude({ answeringAtRelease: false, training: "unknown" });
  const { entries, skipped } = resolveChain({ candidates: [granted], config: { providers: { anthropic: { paidUse: true } } }, paidAllowed: false, purpose: "chat" });
  assert.equal(entries.length, 0);
  assert.equal(skipped[0].reason, "trains_on_prompts");
});

test("unrelated saves (a switch, a price) never change a provider's training status", () => {
  const base: AiConfig = { providers: { gemini: { enabled: true } } };
  const switched: AiConfig = { ...base, providers: { ...base.providers, cloudflare: { enabled: false } }, prices: { gemini: { "gemini-2.5-flash": { input: 1, output: 2 } } } };
  const status = (config: AiConfig) => resolveChain({ candidates: [gemini], config, paidAllowed: false, purpose: "chat" }).entries[0]?.warning;
  assert.equal(status(base), "training_unreviewed");
  assert.equal(status(switched), "training_unreviewed");
});

test("a developer's decision wins over the release rule", () => {
  const allowed = resolveChain({ candidates: [newcomer], config: { providers: { future: { promptTraining: true } } }, paidAllowed: false, purpose: "chat" });
  assert.equal(allowed.entries.length, 1);
  assert.equal(allowed.entries[0].warning, undefined);
  const blocked = resolveChain({ candidates: [gemini], config: { providers: { gemini: { promptTraining: false } } }, paidAllowed: false, purpose: "chat" });
  assert.deepEqual(blocked.skipped, [{ provider: "gemini", model: "g", reason: "trains_on_prompts" }]);
});

test("terms that say no need no permission for chat; training is not checked for blog", () => {
  assert.equal(resolveChain({ candidates: [cloudflare], config: {}, paidAllowed: false, purpose: "chat" }).entries.length, 1);
  assert.equal(resolveChain({ candidates: [newcomer], config: {}, paidAllowed: false, purpose: "blog" }).entries.length, 1);
});
