import assert from "node:assert/strict";
import { test } from "node:test";

import { setProviderEnabled, type ProviderSwitchDeps, type SwitchInput, type StoredConfig } from "./providers";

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

const input = (over: Partial<SwitchInput> = {}): SwitchInput => ({ actor, providerId: "groq", enabled: false, expectedVersion: 2, ...over });

test("refuses before anything else without the MFA window: nothing is read or written", async () => {
  let read = false;
  const { deps, saved } = fakeDeps(null, {
    requireStepUp: async () => ({ ok: false, error: "step_up_needed" }),
    read: async () => {
      read = true;
      return null;
    },
  });
  assert.deepEqual(await setProviderEnabled(input(), deps), { ok: false, error: "step_up_needed" });
  assert.equal(read, false);
  assert.equal(saved.length, 0);
});

test("an id ai-core does not know is refused", async () => {
  const { deps, saved } = fakeDeps({ version: 2, config: {} });
  assert.deepEqual(await setProviderEnabled(input({ providerId: "nope" }), deps), { ok: false, error: "unknown_provider" });
  assert.equal(saved.length, 0);
});

test("a stale version is refused and nothing is written", async () => {
  const { deps, saved } = fakeDeps({ version: 3, config: {} });
  assert.deepEqual(await setProviderEnabled(input({ expectedVersion: 2 }), deps), { ok: false, error: "stale" });
  assert.equal(saved.length, 0);
});

test("switching off adds one version, with the changed path and no provider values in the audit", async () => {
  const { deps, saved } = fakeDeps({ version: 2, config: { providers: { gemini: { enabled: true } }, futureKey: { keep: 1 } } });
  const result = await setProviderEnabled(input(), deps);
  assert.deepEqual(result, { ok: true, changed: true, version: 3 });
  assert.equal(saved.length, 1);
  assert.equal(saved[0].version, 3);
  assert.deepEqual(saved[0].config, { providers: { gemini: { enabled: true }, groq: { enabled: false } }, futureKey: { keep: 1 } });
  assert.deepEqual(saved[0].event, {
    action: "ai.provider.switched",
    actor: { id: "u1", email: "dev@example.com", role: "DEVELOPER" },
    entityType: "AiConfigVersion",
    entityId: "3",
    meta: { version: 3, paths: ["providers.groq.enabled"] },
  });
});

test("switching back on removes the switch, since an absent value means on", async () => {
  const { deps, saved } = fakeDeps({ version: 2, config: { providers: { groq: { enabled: false } } } });
  await setProviderEnabled(input({ enabled: true }), deps);
  assert.deepEqual(saved[0].config, {});
});

test("a save that changes nothing writes nothing", async () => {
  const { deps, saved } = fakeDeps({ version: 2, config: { providers: { groq: { enabled: false } } } });
  assert.deepEqual(await setProviderEnabled(input({ enabled: false }), deps), { ok: true, changed: false, version: 2 });
  assert.equal(saved.length, 0);
});

test("the first save, with nothing saved yet, is version 1", async () => {
  const { deps, saved } = fakeDeps(null);
  assert.deepEqual(await setProviderEnabled(input({ expectedVersion: 0 }), deps), { ok: true, changed: true, version: 1 });
  assert.equal(saved[0].version, 1);
});

test("two saves from the same version: the one the database refuses as taken is reported as stale", async () => {
  const { deps } = fakeDeps({ version: 2, config: {} }, { save: async () => ({ ok: false, error: "taken" }) });
  assert.deepEqual(await setProviderEnabled(input(), deps), { ok: false, error: "stale" });
});

test("a stored configuration that does not match the schema is refused", async () => {
  const { deps, saved } = fakeDeps({ version: 2, config: { providers: { groq: { enabled: "no" } } } });
  assert.deepEqual(await setProviderEnabled(input(), deps), { ok: false, error: "unreadable" });
  assert.equal(saved.length, 0);
});
