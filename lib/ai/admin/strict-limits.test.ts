import assert from "node:assert/strict";
import { test } from "node:test";

import { setStrictLimits } from "./strict-limits";
import type { ProviderSwitchDeps, SaveRow } from "./providers";

// The save core for strict limits (ticket #152): refusals come before any read or write.

const actor = { id: "u1", email: "dev@example.test", role: "DEVELOPER", sid: "s1" };

function fakeDeps(stored: { version: number; config: unknown } | null = null, stepUp: "ok" | "step_up_needed" = "ok") {
  const saved: SaveRow[] = [];
  const reads: string[] = [];
  const deps: ProviderSwitchDeps = {
    requireStepUp: async () => (stepUp === "ok" ? { ok: true } : { ok: false, error: "step_up_needed" }),
    read: async () => {
      reads.push("read");
      return stored;
    },
    save: async (row) => {
      saved.push(row);
      return { ok: true };
    },
  };
  return { deps, saved, reads };
}

test("without the MFA window nothing is read or written", async () => {
  const { deps, saved, reads } = fakeDeps(null, "step_up_needed");
  const result = await setStrictLimits({ actor, providerId: "voyage", limits: { total: { tokens: 1000 } }, expectedVersion: 0 }, deps);
  assert.deepEqual(result, { ok: false, error: "step_up_needed" });
  assert.equal(reads.length, 0);
  assert.equal(saved.length, 0);
});

test("Voyage's total cannot be cleared: an error, and nothing is saved", async () => {
  const { deps, saved } = fakeDeps();
  assert.deepEqual(await setStrictLimits({ actor, providerId: "voyage", limits: { minute: { requests: 2 } }, expectedVersion: 0 }, deps), { ok: false, error: "total_required" });
  assert.equal(saved.length, 0);
});

test("Voyage's total above its free allowance is refused", async () => {
  const { deps } = fakeDeps();
  assert.deepEqual(await setStrictLimits({ actor, providerId: "voyage", limits: { total: { tokens: 200_000_001 } }, expectedVersion: 0 }, deps), { ok: false, error: "above_allowance" });
});

test("a developer sets Voyage's total with tokens used elsewhere; one new version and its audit row", async () => {
  const { deps, saved } = fakeDeps({ version: 4, config: { providers: { voyage: { enabled: true } } } });
  const result = await setStrictLimits({ actor, providerId: "voyage", limits: { total: { tokens: 150_000_000 }, usedElsewhere: 2_000_000 }, expectedVersion: 4 }, deps);
  assert.deepEqual(result, { ok: true, changed: true, version: 5 });
  assert.deepEqual(saved[0].config.limits, { strict: { voyage: { total: { tokens: 150_000_000 }, usedElsewhere: 2_000_000 } } });
  assert.deepEqual(saved[0].config.providers, { voyage: { enabled: true } });
  assert.equal(saved[0].event.action, "ai.limits.strict");
});

test("a stale version is refused", async () => {
  const { deps, saved } = fakeDeps({ version: 4, config: {} });
  assert.deepEqual(await setStrictLimits({ actor, providerId: "voyage", limits: { total: { tokens: 1000 } }, expectedVersion: 3 }, deps), { ok: false, error: "stale" });
  assert.equal(saved.length, 0);
});

test("negative used elsewhere and unknown keys are invalid", async () => {
  const { deps } = fakeDeps();
  assert.deepEqual(await setStrictLimits({ actor, providerId: "voyage", limits: { total: { tokens: 1000 }, usedElsewhere: -1 }, expectedVersion: 0 }, deps), { ok: false, error: "invalid" });
  assert.deepEqual(await setStrictLimits({ actor, providerId: "voyage", limits: { total: { tokens: 1000 }, cost: 3 }, expectedVersion: 0 }, deps), { ok: false, error: "invalid" });
});

test("an unchanged value saves nothing", async () => {
  const { deps, saved } = fakeDeps({ version: 2, config: { limits: { strict: { gemini: { minute: { requests: 3 } } } } } });
  assert.deepEqual(await setStrictLimits({ actor, providerId: "gemini", limits: { minute: { requests: 3 } }, expectedVersion: 2 }, deps), { ok: true, changed: false, version: 2 });
  assert.equal(saved.length, 0);
});

test("Cloudflare's daily neurons: up to its free allowance, and for no other provider", async () => {
  const { deps, saved } = fakeDeps();
  const save = (providerId: string, dailyNeurons: number) => setStrictLimits({ actor, providerId, limits: { dailyNeurons }, expectedVersion: 0 }, deps);
  assert.deepEqual(await save("cloudflare", 10_001), { ok: false, error: "above_allowance" });
  assert.deepEqual(await save("groq", 100), { ok: false, error: "invalid" });
  assert.equal(saved.length, 0);
  assert.equal((await save("cloudflare", 4_000)).ok, true);
  assert.deepEqual(saved[0].config.limits, { strict: { cloudflare: { dailyNeurons: 4_000 } } });
});
