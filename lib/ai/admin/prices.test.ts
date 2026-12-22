import assert from "node:assert/strict";
import { test } from "node:test";

import { setModelPrice, type PriceInput } from "./prices";
import type { ProviderSwitchDeps, StoredConfig } from "./providers";

const actor = { id: "u1", email: "dev@example.com", role: "DEVELOPER", sid: "s1" };

function fakeDeps(stored: StoredConfig | null, overrides: Partial<ProviderSwitchDeps> = {}) {
  const saved: Array<Parameters<ProviderSwitchDeps["save"]>[0]> = [];
  const deps: ProviderSwitchDeps = {
    requireStepUp: async () => ({ ok: true }),
    read: async () => stored,
    save: async (row) => {
      saved.push(row);
      return { ok: true };
    },
    ...overrides,
  };
  return { deps, saved };
}

const input = (over: Partial<PriceInput> = {}): PriceInput => ({
  actor,
  providerId: "anthropic",
  model: "claude-opus-5-6",
  price: { input: 4, output: 20 },
  expectedVersion: 2,
  ...over,
});

test("refused without the MFA window: nothing is read or written", async () => {
  let read = false;
  const { deps, saved } = fakeDeps(null, {
    requireStepUp: async () => ({ ok: false, error: "step_up_needed" }),
    read: async () => {
      read = true;
      return null;
    },
  });
  assert.deepEqual(await setModelPrice(input(), deps), { ok: false, error: "step_up_needed" });
  assert.equal(read, false);
  assert.equal(saved.length, 0);
});

test("an unknown provider is refused", async () => {
  const { deps, saved } = fakeDeps({ version: 2, config: {} });
  assert.deepEqual(await setModelPrice(input({ providerId: "nope" }), deps), { ok: false, error: "unknown_provider" });
  assert.equal(saved.length, 0);
});

test("a price that is negative, not finite, or above the maximum is refused", async () => {
  for (const price of [{ input: -1, output: 1 }, { input: Number.NaN, output: 1 }, { input: 1, output: Number.POSITIVE_INFINITY }, { input: 1001, output: 1 }]) {
    const { deps, saved } = fakeDeps({ version: 2, config: {} });
    assert.deepEqual(await setModelPrice(input({ price }), deps), { ok: false, error: "invalid_price" });
    assert.equal(saved.length, 0);
  }
});

test("a stale version is refused and nothing is written", async () => {
  const { deps, saved } = fakeDeps({ version: 3, config: {} });
  assert.deepEqual(await setModelPrice(input({ expectedVersion: 2 }), deps), { ok: false, error: "stale" });
  assert.equal(saved.length, 0);
});

test("a change adds one version, keeps unknown keys and other prices, and audits the path only", async () => {
  const { deps, saved } = fakeDeps({
    version: 2,
    config: { providers: { gemini: { enabled: true } }, prices: { anthropic: { "claude-haiku-5-5": { input: 1, output: 2 } } }, futureKey: { keep: 1 } },
  });
  assert.deepEqual(await setModelPrice(input(), deps), { ok: true, changed: true, version: 3 });
  assert.equal(saved.length, 1);
  assert.deepEqual(saved[0].config, {
    providers: { gemini: { enabled: true } },
    prices: { anthropic: { "claude-haiku-5-5": { input: 1, output: 2 }, "claude-opus-5-6": { input: 4, output: 20 } } },
    futureKey: { keep: 1 },
  });
  assert.deepEqual(saved[0].event, {
    action: "ai.price.changed",
    actor: { id: "u1", email: "dev@example.com", role: "DEVELOPER" },
    entityType: "AiConfigVersion",
    entityId: "3",
    meta: { version: 3, paths: ["prices.anthropic.claude-opus-5-6"] },
  });
  assert.ok(!JSON.stringify(saved[0].event).includes("4"), "no price value in the audit row");
});

test("null removes the change and drops empty maps", async () => {
  const { deps, saved } = fakeDeps({ version: 2, config: { prices: { anthropic: { "claude-opus-5-6": { input: 4, output: 20 } } } } });
  assert.deepEqual(await setModelPrice(input({ price: null }), deps), { ok: true, changed: true, version: 3 });
  assert.deepEqual(saved[0].config, {});
});

test("a save that loses the version race reports stale", async () => {
  const { deps } = fakeDeps({ version: 2, config: {} }, { save: async () => ({ ok: false, error: "taken" }) });
  assert.deepEqual(await setModelPrice(input(), deps), { ok: false, error: "stale" });
});

test("the same price again writes nothing: changed false, no version, no audit row", async () => {
  const { deps, saved } = fakeDeps({ version: 2, config: { prices: { anthropic: { "claude-opus-5-6": { input: 4, output: 20 } } } } });
  assert.deepEqual(await setModelPrice(input(), deps), { ok: true, changed: false, version: 2 });
  assert.equal(saved.length, 0);
});

test("removing an edit that does not exist writes nothing", async () => {
  const { deps, saved } = fakeDeps({ version: 2, config: {} });
  assert.deepEqual(await setModelPrice(input({ price: null }), deps), { ok: true, changed: false, version: 2 });
  assert.equal(saved.length, 0);
});

test("prototype keys as model ids are refused before anything is read or written", async () => {
  for (const model of ["__proto__", "constructor", "prototype"]) {
    let read = false;
    const { deps, saved } = fakeDeps(null, {
      read: async () => {
        read = true;
        return null;
      },
    });
    assert.deepEqual(await setModelPrice(input({ model }), deps), { ok: false, error: "invalid_model" });
    assert.equal(read, false);
    assert.equal(saved.length, 0);
  }
});

test("a model named like an Object prototype key is stored as an ordinary key", async () => {
  const { deps, saved } = fakeDeps({ version: 2, config: {} });
  assert.deepEqual(await setModelPrice(input({ model: "toString" }), deps), { ok: true, changed: true, version: 3 });
  assert.deepEqual(saved[0].config, { prices: { anthropic: { toString: { input: 4, output: 20 } } } });
});
