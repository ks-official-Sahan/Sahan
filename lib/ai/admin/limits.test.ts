import assert from "node:assert/strict";
import { test } from "node:test";

import { LIMIT_PERMISSIONS, setModelLimits, setProviderLimits, type LimitStore, type ModelLimitsInput, type ProviderLimitsInput } from "./limits";

const developer = { id: "u1", email: "dev@example.com", role: "DEVELOPER", sid: "s1" };
const DAILY_REQUESTS = { daily: { requests: 10 } };

function fakeStore(stored: { version: number; config: unknown } | null, overrides: Partial<LimitStore> = {}) {
  const saved: Array<Parameters<LimitStore["save"]>[0]> = [];
  const store: LimitStore = {
    read: async () => stored,
    save: async (row) => {
      saved.push(row);
      return { ok: true };
    },
    ...overrides,
  };
  return { store, saved };
}

const providerInput = (over: Partial<ProviderLimitsInput> = {}): ProviderLimitsInput => ({ actor: developer, providerId: "anthropic", limits: DAILY_REQUESTS, expectedVersion: 2, envPaid: true, ...over });
const modelInput = (over: Partial<ModelLimitsInput> = {}): ModelLimitsInput => ({ actor: { ...developer, role: "SUPER_ADMIN" }, providerId: "anthropic", model: "claude-opus-5-6", limits: DAILY_REQUESTS, expectedVersion: 2, envPaid: true, ...over });

test("each limit kind has its own permission: providers need manageAiProviders, models need manageAi", () => {
  assert.deepEqual(LIMIT_PERMISSIONS, { provider: "manageAiProviders", model: "manageAi" });
});

test("a provider limit without the MFA window reads and writes nothing", async () => {
  let read = false;
  const { store, saved } = fakeStore(null, { read: async () => ((read = true), null) });
  const result = await setProviderLimits(providerInput(), { ...store, requireStepUp: async () => ({ ok: false, error: "step_up_needed" }) });
  assert.deepEqual(result, { ok: false, error: "step_up_needed" });
  assert.equal(read, false);
  assert.equal(saved.length, 0);
});

test("a model limit needs no MFA window: it saves with the store alone", async () => {
  const { store, saved } = fakeStore({ version: 2, config: {} });
  assert.deepEqual(await setModelLimits(modelInput(), store), { ok: true, changed: true, version: 3 });
  assert.equal(saved.length, 1);
});

test("a stale version is refused and nothing is written", async () => {
  const { store, saved } = fakeStore({ version: 3, config: {} });
  assert.deepEqual(await setProviderLimits(providerInput({ expectedVersion: 2 }), { ...store, requireStepUp: async () => ({ ok: true }) }), { ok: false, error: "stale" });
  assert.equal(saved.length, 0);
});

test("saving the limits already saved writes nothing", async () => {
  const { store, saved } = fakeStore({ version: 2, config: { limits: { providers: { anthropic: DAILY_REQUESTS } } } });
  assert.deepEqual(await setProviderLimits(providerInput(), { ...store, requireStepUp: async () => ({ ok: true }) }), { ok: true, changed: false, version: 2 });
  assert.equal(saved.length, 0);
});

test("a provider limit adds one version, keeps other keys, and audits the path only", async () => {
  const { store, saved } = fakeStore({ version: 2, config: { futureKey: { keep: 1 }, switches: { chatbot: true } } });
  assert.deepEqual(await setProviderLimits(providerInput(), { ...store, requireStepUp: async () => ({ ok: true }) }), { ok: true, changed: true, version: 3 });
  assert.deepEqual(saved[0].config, { futureKey: { keep: 1 }, switches: { chatbot: true }, limits: { providers: { anthropic: DAILY_REQUESTS } } });
  assert.equal(saved[0].event.action, "ai.limits.provider");
  assert.deepEqual(saved[0].event.meta, { version: 3, paths: ["limits.providers.anthropic"] });
});

test("an empty set removes the saved limit and the limits key when nothing is left", async () => {
  const { store, saved } = fakeStore({ version: 2, config: { limits: { providers: { anthropic: DAILY_REQUESTS } } } });
  await setProviderLimits(providerInput({ limits: {} }), { ...store, requireStepUp: async () => ({ ok: true }) });
  assert.deepEqual(saved[0].config, {});
});

test("a model limit above its provider's is refused, and equal is allowed", async () => {
  const stored = { version: 2, config: { limits: { providers: { anthropic: { daily: { requests: 10 } } } } } };
  const above = fakeStore(stored);
  assert.deepEqual(await setModelLimits(modelInput({ limits: { daily: { requests: 11 } } }), above.store), { ok: false, error: "above_provider" });
  assert.equal(above.saved.length, 0);
  const equal = fakeStore(stored);
  assert.deepEqual(await setModelLimits(modelInput({ limits: { daily: { requests: 10 } } }), equal.store), { ok: true, changed: true, version: 3 });
});

test("a model limit with no provider limit for the same period is allowed", async () => {
  const { store } = fakeStore({ version: 2, config: { limits: { providers: { anthropic: { monthly: { requests: 5 } } } } } });
  assert.equal((await setModelLimits(modelInput({ limits: { daily: { requests: 1000 } } }), store)).ok, true);
});

test("lowering the provider's limit later keeps the saved model limit as it was", async () => {
  const { store, saved } = fakeStore({ version: 2, config: { limits: { providers: { anthropic: { daily: { requests: 100 } } }, models: { anthropic: { "claude-opus-5-6": { daily: { requests: 50 } } } } } } });
  assert.equal((await setProviderLimits(providerInput({ limits: { daily: { requests: 20 } } }), { ...store, requireStepUp: async () => ({ ok: true }) })).ok, true);
  assert.deepEqual(saved[0].config, { limits: { providers: { anthropic: { daily: { requests: 20 } } }, models: { anthropic: { "claude-opus-5-6": { daily: { requests: 50 } } } } } });
});

test("a cost limit on a model without a known price is refused; a priced model accepts it", async () => {
  const unpriced = fakeStore({ version: 2, config: {} });
  assert.deepEqual(await setModelLimits(modelInput({ model: "gpt-5-mini", limits: { daily: { cost: 1_000_000 } } }), unpriced.store), { ok: false, error: "cost_needs_price" });
  const priced = fakeStore({ version: 2, config: {} });
  assert.equal((await setModelLimits(modelInput({ limits: { daily: { cost: 1_000_000 } } }), priced.store)).ok, true);
});

test("a provider cost limit needs a price for every built-in model it covers", async () => {
  const provider = fakeStore({ version: 2, config: {} });
  const deps = { ...provider.store, requireStepUp: async () => ({ ok: true as const }) };
  assert.deepEqual(await setProviderLimits(providerInput({ providerId: "openai", limits: { daily: { cost: 1 } } }), deps), { ok: false, error: "cost_needs_price" });
});

test("a free tier with paid use on has no known price, so its cost limit is refused", async () => {
  const deps = { ...fakeStore({ version: 2, config: { providers: { gemini: { paidUse: true } } } }).store, requireStepUp: async () => ({ ok: true as const }) };
  assert.deepEqual(await setProviderLimits(providerInput({ providerId: "gemini", limits: { daily: { cost: 1 } } }), deps), { ok: false, error: "cost_needs_price" });
});

test("an unknown provider, an invalid model id and an invalid value are refused and nothing is written", async () => {
  const { store, saved } = fakeStore({ version: 2, config: {} });
  const ok = { ...store, requireStepUp: async () => ({ ok: true as const }) };
  assert.deepEqual(await setProviderLimits(providerInput({ providerId: "nope" }), ok), { ok: false, error: "unknown_provider" });
  assert.deepEqual(await setModelLimits(modelInput({ model: "__proto__" }), store), { ok: false, error: "invalid_model" });
  assert.deepEqual(await setModelLimits(modelInput({ limits: { daily: { requests: 0 } } }), store), { ok: false, error: "invalid" });
  assert.equal(saved.length, 0);
});

test("an unreadable saved configuration is refused", async () => {
  const { store } = fakeStore({ version: 2, config: { limits: "not an object" } });
  assert.deepEqual(await setModelLimits(modelInput(), store), { ok: false, error: "unreadable" });
});

test("a lost race on save is reported as stale", async () => {
  const { store } = fakeStore({ version: 2, config: {} }, { save: async () => ({ ok: false, error: "taken" }) });
  assert.deepEqual(await setModelLimits(modelInput(), store), { ok: false, error: "stale" });
});

test("saving or removing a usage limit keeps the strict limits", async () => {
  const strict = { voyage: { total: { tokens: 1_000 } } };
  const store = fakeStore({ version: 2, config: { limits: { providers: { anthropic: DAILY_REQUESTS }, strict } } });
  await setProviderLimits(providerInput({ limits: {} }), { ...store.store, requireStepUp: async () => ({ ok: true }) });
  await setModelLimits(modelInput(), store.store);
  assert.deepEqual(store.saved[0].config.limits, { strict });
  assert.deepEqual(store.saved[1].config.limits, { providers: { anthropic: DAILY_REQUESTS }, models: { anthropic: { "claude-opus-5-6": DAILY_REQUESTS } }, strict });
});
