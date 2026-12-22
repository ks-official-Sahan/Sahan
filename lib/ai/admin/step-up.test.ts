import assert from "node:assert/strict";
import { test } from "node:test";

import { beginPasskeyUnlock, beginTotpUnlock, completePasskeyUnlock, completeTotpUnlock, lockStepUp, type StepUpDeps } from "./step-up";

const NOW = new Date("2026-12-22T10:00:00.000Z");
const actor = { id: "user-1", email: "dev@example.com", sid: "sid-a", unlockAllowed: true };

function fakeDeps(over: Partial<StepUpDeps> = {}) {
  const calls: string[] = [];
  const audits: string[] = [];
  const windows: Array<{ sessionId: string; stepUpAt: Date | null }> = [];
  const deps: StepUpDeps = {
    now: () => NOW,
    hasStrongFactor: async () => true,
    limit: async () => true,
    openTicket: async () => "ticket-1",
    // Only the authenticator app's current code passes; emailed and recovery codes do not.
    verifyCode: async ({ code }) => {
      calls.push(`verify:${code}`);
      return code === "123456" ? { ok: true } : { ok: false, reason: "invalid" };
    },
    consumeTicket: async () => true,
    passkeyOptions: async () => ({ challengeId: "pk-1", options: { challenge: "c" } as never }),
    verifyPasskey: async ({ response }) => {
      calls.push("passkey");
      return (response as { ok?: boolean }).ok === true;
    },
    writeWindow: async (input) => {
      windows.push({ sessionId: input.sessionId, stepUpAt: input.stepUpAt });
      audits.push(input.event.action);
    },
    invalidateSession: async (sid) => void calls.push(`invalidate:${sid}`),
    audit: async (event) => void audits.push(event.action),
    ...over,
  };
  return { deps, calls, audits, windows };
}

test("a valid authenticator code opens the window in this session and audits without the code", async () => {
  const f = fakeDeps();
  const begun = await beginTotpUnlock(actor, f.deps);
  assert.deepEqual(begun, { ok: true, challengeId: "ticket-1" });
  const done = await completeTotpUnlock(actor, { challengeId: "ticket-1", code: "123456" }, f.deps);
  assert.deepEqual(done, { ok: true, secondsLeft: 1800 });
  assert.deepEqual(f.windows, [{ sessionId: "sid-a", stepUpAt: NOW }]);
  assert.deepEqual(f.audits, ["auth.step_up.unlocked"]);
  assert.ok(f.calls.includes("invalidate:sid-a"));
});

test("an emailed or recovery code is refused: only the authenticator is wired here", async () => {
  for (const code of ["654321", "ABCD-1234-EF"]) {
    const f = fakeDeps();
    const result = await completeTotpUnlock(actor, { challengeId: "ticket-1", code }, f.deps);
    assert.deepEqual(result, { ok: false, error: "invalid" });
    assert.deepEqual(f.windows, []);
    assert.deepEqual(f.audits, ["auth.step_up.failed"]);
  }
});

test("a failed code is audited with no code in the row", async () => {
  const seen: unknown[] = [];
  const f = fakeDeps({ audit: async (event) => void seen.push(event) });
  await completeTotpUnlock(actor, { challengeId: "ticket-1", code: "000000" }, f.deps);
  assert.equal(JSON.stringify(seen).includes("000000"), false);
});

test("a user without manageAi or manageAiProviders is refused before anything is checked", async () => {
  const f = fakeDeps();
  const denied = { ...actor, unlockAllowed: false };
  assert.deepEqual(await beginTotpUnlock(denied, f.deps), { ok: false, error: "forbidden" });
  assert.deepEqual(await completeTotpUnlock(denied, { challengeId: "ticket-1", code: "123456" }, f.deps), { ok: false, error: "forbidden" });
  assert.deepEqual(await beginPasskeyUnlock(denied, f.deps), { ok: false, error: "forbidden" });
  assert.deepEqual(f.calls, []);
  assert.deepEqual(f.windows, []);
});

test("someone with no authenticator app or passkey is sent to add one, and no ticket is opened", async () => {
  let opened = false;
  const f = fakeDeps({ hasStrongFactor: async () => false, openTicket: async () => ((opened = true), "t") });
  assert.deepEqual(await beginTotpUnlock(actor, f.deps), { ok: false, error: "no_strong_factor" });
  assert.equal(opened, false);
});

test("the step-up attempt limit is checked before any code or passkey is tried", async () => {
  const f = fakeDeps({ limit: async () => false });
  assert.deepEqual(await completeTotpUnlock(actor, { challengeId: "ticket-1", code: "123456" }, f.deps), { ok: false, error: "limited" });
  assert.deepEqual(await completePasskeyUnlock(actor, { challengeId: "pk-1", response: { ok: true } }, f.deps), { ok: false, error: "limited" });
  assert.deepEqual(f.calls, []);
  assert.deepEqual(f.windows, []);
});

test("a ticket that was verified already is used once: a second use is refused", async () => {
  const f = fakeDeps({ consumeTicket: async () => false });
  assert.deepEqual(await completeTotpUnlock(actor, { challengeId: "ticket-1", code: "123456" }, f.deps), { ok: false, error: "expired" });
  assert.deepEqual(f.windows, []);
});

test("a passkey opens the window; one that fails does not", async () => {
  const f = fakeDeps();
  assert.deepEqual(await completePasskeyUnlock(actor, { challengeId: "pk-1", response: { ok: true } }, f.deps), { ok: true, secondsLeft: 1800 });
  assert.deepEqual(f.windows, [{ sessionId: "sid-a", stepUpAt: NOW }]);

  const g = fakeDeps();
  assert.deepEqual(await completePasskeyUnlock(actor, { challengeId: "pk-1", response: { ok: false } }, g.deps), { ok: false, error: "invalid" });
  assert.deepEqual(g.windows, []);
  assert.deepEqual(g.audits, ["auth.step_up.failed"]);
});

test("Lock now ends the window for this session, is audited, and clears its cache", async () => {
  const f = fakeDeps();
  assert.deepEqual(await lockStepUp(actor, f.deps), { ok: true });
  assert.deepEqual(f.windows, [{ sessionId: "sid-a", stepUpAt: null }]);
  assert.deepEqual(f.audits, ["auth.step_up.locked"]);
  assert.ok(f.calls.includes("invalidate:sid-a"));
});
