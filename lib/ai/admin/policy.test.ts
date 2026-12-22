import assert from "node:assert/strict";
import { test } from "node:test";

import { setProviderPolicy, type PolicyDeps, type PolicyInput } from "./policy";

const actor = { id: "u1", email: "dev@example.com", role: "DEVELOPER", sid: "s1" };

function fakeDeps(stored: { version: number; config: unknown } | null, overrides: Partial<PolicyDeps> = {}) {
  const saved: Array<Parameters<PolicyDeps["save"]>[0]> = [];
  const deps: PolicyDeps = {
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

const input = (over: Partial<PolicyInput> = {}): PolicyInput => ({ actor, providerId: "anthropic", field: "paidUse", value: true, expectedVersion: 2, ...over });

test("refuses without the MFA window: nothing is read or written", async () => {
  let read = false;
  const { deps, saved } = fakeDeps(null, {
    requireStepUp: async () => ({ ok: false, error: "step_up_needed" }),
    read: async () => {
      read = true;
      return null;
    },
  });
  assert.deepEqual(await setProviderPolicy(input(), deps), { ok: false, error: "step_up_needed" });
  assert.equal(read, false);
  assert.equal(saved.length, 0);
});

test("an unknown provider id is refused", async () => {
  const { deps, saved } = fakeDeps({ version: 2, config: {} });
  assert.deepEqual(await setProviderPolicy(input({ providerId: "nope" }), deps), { ok: false, error: "unknown_provider" });
  assert.equal(saved.length, 0);
});

test("a stale version is refused", async () => {
  const { deps, saved } = fakeDeps({ version: 3, config: {} });
  assert.deepEqual(await setProviderPolicy(input({ expectedVersion: 2 }), deps), { ok: false, error: "stale" });
  assert.equal(saved.length, 0);
});

test("saving the value it already has writes nothing", async () => {
  const { deps, saved } = fakeDeps({ version: 2, config: { providers: { anthropic: { paidUse: true } } } });
  assert.deepEqual(await setProviderPolicy(input({ value: true }), deps), { ok: true, changed: false, version: 2 });
  assert.equal(saved.length, 0);
});

test("granting paid use adds one version, changes only that field, and audits the path without any value", async () => {
  const { deps, saved } = fakeDeps({ version: 2, config: { providers: { gemini: { enabled: true } }, futureKey: { keep: 1 } } });
  assert.deepEqual(await setProviderPolicy(input(), deps), { ok: true, changed: true, version: 3 });
  assert.deepEqual(saved[0].config, { providers: { gemini: { enabled: true }, anthropic: { paidUse: true } }, futureKey: { keep: 1 } });
  assert.equal(saved[0].event.action, "ai.provider.policy");
  assert.deepEqual(saved[0].event.meta, { version: 3, paths: ["providers.anthropic.paidUse"] });
});

test("null removes the saved value so the environment applies again", async () => {
  const { deps, saved } = fakeDeps({ version: 2, config: { providers: { anthropic: { paidUse: true, enabled: true } } } });
  assert.deepEqual(await setProviderPolicy(input({ value: null }), deps), { ok: true, changed: true, version: 3 });
  assert.deepEqual(saved[0].config, { providers: { anthropic: { enabled: true } } });
});

test("prompt training is a separate field", async () => {
  const { deps, saved } = fakeDeps({ version: 2, config: {} });
  await setProviderPolicy(input({ field: "promptTraining", value: true, providerId: "gemini" }), deps);
  assert.deepEqual(saved[0].config, { providers: { gemini: { promptTraining: true } } });
});
