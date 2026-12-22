import assert from "node:assert/strict";
import { test } from "node:test";

import { checkStepUp, createRequireStepUp, type StepUpSessionRow } from "./step-up-rules";

const T0 = new Date("2026-12-22T10:00:00.000Z");
const MINUTE = 60_000;
const user = { id: "user-1", sid: "sid-a" };
const live = (over: Partial<StepUpSessionRow> = {}): StepUpSessionRow => ({
  userId: "user-1",
  stepUpAt: T0,
  revokedAt: null,
  expiresAt: new Date(T0.getTime() + 12 * 60 * MINUTE),
  disabled: false,
  ...over,
});

test("the window passes at once and is refused at the exact 30-minute edge", () => {
  assert.deepEqual(checkStepUp(live(), user, T0), { ok: true });
  assert.deepEqual(checkStepUp(live(), user, new Date(T0.getTime() + 30 * MINUTE - 1)), { ok: true });
  assert.deepEqual(checkStepUp(live(), user, new Date(T0.getTime() + 30 * MINUTE)), { ok: false, error: "step_up_needed" });
});

test("no check yet, or a check in the future, asks for step-up", () => {
  assert.deepEqual(checkStepUp(live({ stepUpAt: null }), user, T0), { ok: false, error: "step_up_needed" });
  assert.deepEqual(checkStepUp(live({ stepUpAt: new Date(T0.getTime() + 1000) }), user, T0), { ok: false, error: "step_up_needed" });
});

test("a revoked, expired or disabled session, or another user's row, ends the check at once", () => {
  const within = new Date(T0.getTime() + 1 * MINUTE);
  assert.deepEqual(checkStepUp(live({ revokedAt: T0 }), user, within), { ok: false, error: "session_ended" });
  assert.deepEqual(checkStepUp(live({ expiresAt: within }), user, within), { ok: false, error: "session_ended" });
  assert.deepEqual(checkStepUp(live({ disabled: true }), user, within), { ok: false, error: "session_ended" });
  assert.deepEqual(checkStepUp(live({ userId: "user-2" }), user, within), { ok: false, error: "session_ended" });
  assert.deepEqual(checkStepUp(null, user, within), { ok: false, error: "session_ended" });
});

test("another session of the same user stays locked: the check is per session row", async () => {
  const rows: Record<string, StepUpSessionRow> = {
    "sid-a": live(),
    "sid-b": live({ stepUpAt: null }),
  };
  const requireStepUp = createRequireStepUp(async (sid) => rows[sid] ?? null, () => T0);
  assert.deepEqual(await requireStepUp({ id: "user-1", sid: "sid-a" }), { ok: true });
  assert.deepEqual(await requireStepUp({ id: "user-1", sid: "sid-b" }), { ok: false, error: "step_up_needed" });
});

test("signing out or revoking the session ends the check for the next request", async () => {
  let row = live();
  const requireStepUp = createRequireStepUp(async () => row, () => T0);
  assert.deepEqual(await requireStepUp(user), { ok: true });
  row = { ...row, revokedAt: T0 };
  assert.deepEqual(await requireStepUp(user), { ok: false, error: "session_ended" });
});
