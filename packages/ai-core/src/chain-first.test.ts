import assert from "node:assert/strict";
import { test } from "node:test";

import { choosableModels, realProviders, resolvedProviders, withFirst } from "./adapters";
import type { AiConfig } from "./config";
import { parseAiEnv } from "./env";

// One writer's chosen model (#153): the same resolver rules as the chain, placed first.

const env = parseAiEnv({ GEMINI_API_KEY: "k-gemini", GROQ_API_KEY: "k-groq", ANTHROPIC_API_KEY: "k-anthropic" });
const paidEnv = parseAiEnv({ GEMINI_API_KEY: "k-gemini", ANTHROPIC_API_KEY: "k-anthropic", AI_ALLOW_PAID: "true" });
const claude = { provider: "anthropic", model: "claude-sonnet-5-5" };

const ids = (list: { provider: string }[]) => [...new Set(list.map((each) => each.provider))].sort();
const offered = (e: typeof env, config: AiConfig = {}, usage?: Parameters<typeof choosableModels>[0]["usage"]) => choosableModels({ env: e, purpose: "blog", config, usage });
const base = (e: typeof env, config: AiConfig) => resolvedProviders(e, "blog", config);
const names = (list: readonly { name: string }[]) => list.map((each) => each.name);

test("only configured providers that are on and allowed Paid use are offered, with names and ids only", () => {
  const list = offered(env);
  assert.deepEqual(ids(list), ["gemini", "groq"]);
  assert.deepEqual(Object.keys(list[0]!).sort(), ["model", "name", "provider"]);
  assert.deepEqual(ids(offered(env, { providers: { groq: { enabled: false } } })), ["gemini"]);
  assert.deepEqual(ids(offered(paidEnv)), ["anthropic", "gemini"]);
  assert.deepEqual(ids(offered(env, { providers: { anthropic: { paidUse: true } } })), ["anthropic", "gemini", "groq"]);
});

test("a provider at its usage limit is not offered", () => {
  const config: AiConfig = { limits: { providers: { gemini: { monthly: { requests: 1 } } } } };
  const now = new Date();
  const row = { day: now.toISOString().slice(0, 10), providerId: "gemini", model: "", requests: 1, inputTokens: 0, outputTokens: 0, costMicros: 0, unpriced: 0 };
  const usage = { kind: "rows" as const, now, rows: [row] };
  assert.equal(ids(offered(env, config, usage)).includes("gemini"), false);
});

test("the list and the recheck agree on every model", () => {
  const config: AiConfig = { providers: { groq: { enabled: false } } };
  for (const each of offered(env, config)) {
    assert.equal(withFirst({ env, purpose: "blog", config }, base(env, config), each).choice.ok, true, each.model);
  }
});

test("the chosen model goes first and the chain follows without a duplicate of it", () => {
  const config: AiConfig = { chains: { main: [{ provider: "gemini", model: "gemini-2.5-flash" }, { provider: "groq", model: "openai/gpt-oss-120b" }] } };
  const chain = base(env, config);
  const result = withFirst({ env, purpose: "blog", config }, chain, { provider: "groq", model: "openai/gpt-oss-120b" });
  assert.deepEqual(result.choice, { ok: true, name: "groq/openai/gpt-oss-120b" });
  assert.deepEqual(names(result.providers), ["groq/openai/gpt-oss-120b", "gemini/gemini-2.5-flash"]);
  assert.deepEqual(names(result.entries), names(result.providers));
  assert.deepEqual(result.providers.map((p) => p.priority), [0, 1]);
});

test("a chosen paid model leads even over a chain ordered by speed, and is not a last resort", () => {
  const chain = { providers: realProviders(paidEnv, "blog"), entries: realProviders(paidEnv, "blog").map((p) => ({ name: p.name, group: p.group!, model: p.model ?? null })), skipped: [] };
  const result = withFirst({ env: paidEnv, purpose: "blog", config: {} }, chain, claude);
  assert.equal(result.providers[0]!.name, "anthropic/claude-sonnet-5-5");
  assert.equal(result.providers[0]!.lastResort, false);
  assert.equal(result.providers[0]!.priority, 0);
  assert.equal(result.providers.length, chain.providers.length + (chain.providers.some((p) => p.model === claude.model) ? 0 : 1));
});

test("a choice that no longer passes is skipped with its reason, and the chain is unchanged", () => {
  const config: AiConfig = { providers: { groq: { enabled: false } } };
  const chain = base(env, config);
  for (const [first, reason] of [
    [{ provider: "groq", model: "openai/gpt-oss-120b" }, "off"],
    [claude, "needs_paid_use"],
    [{ provider: "mistral", model: "mistral-medium-latest" }, "not_configured"],
    [{ provider: "gemini", model: "made-up" }, "unknown_model"],
    [{ provider: "nobody", model: "m" }, "not_configured"],
  ] as const) {
    const result = withFirst({ env, purpose: "blog", config }, chain, first);
    assert.equal(result.choice.ok, false);
    assert.equal(!result.choice.ok && result.choice.skip.reason, reason);
    assert.equal(result.providers, chain.providers);
    assert.equal(result.entries, chain.entries);
  }
});

test("AI_PROVIDER_ORDER is the whole set while no list is saved, and not once one is", () => {
  const ordered = parseAiEnv({ GEMINI_API_KEY: "k-gemini", GROQ_API_KEY: "k-groq", AI_PROVIDER_ORDER: "gemini" });
  assert.deepEqual(ids(offered(ordered)), ["gemini"]);
  assert.deepEqual(ids(offered(ordered, { chains: { main: [{ provider: "gemini", model: "gemini-2.5-flash" }] } })), ["gemini", "groq"]);
});
