import assert from "node:assert/strict";
import { test } from "node:test";

import { runWithStepUp } from "./run-with-step-up";

test("an action that passes runs once and never asks", async () => {
  let runs = 0;
  let asked = 0;
  const result = await runWithStepUp(async () => (runs++, { ok: true as const }), async () => (asked++, true));
  assert.deepEqual(result, { ok: true });
  assert.equal(runs, 1);
  assert.equal(asked, 0);
});

test("a refused action asks, then repeats the same action exactly once", async () => {
  const answers = [{ ok: false, error: "step_up_needed" }, { ok: true }];
  let runs = 0;
  let asked = 0;
  const result = await runWithStepUp(
    async () => answers[runs++] as { ok: boolean; error?: string },
    async () => (asked++, true)
  );
  assert.deepEqual(result, { ok: true });
  assert.equal(runs, 2);
  assert.equal(asked, 1);
});

test("if the repeat is refused again, it stops: no second question", async () => {
  let runs = 0;
  let asked = 0;
  const result = await runWithStepUp(
    async () => (runs++, { ok: false, error: "step_up_needed" }),
    async () => (asked++, true)
  );
  assert.deepEqual(result, { ok: false, error: "step_up_needed" });
  assert.equal(runs, 2);
  assert.equal(asked, 1);
});

test("cancelling the question leaves the action undone", async () => {
  let runs = 0;
  const result = await runWithStepUp(async () => (runs++, { ok: false, error: "step_up_needed" }), async () => false);
  assert.deepEqual(result, { ok: false, error: "step_up_cancelled" });
  assert.equal(runs, 1);
});

test("other refusals are returned as they are, without asking", async () => {
  let asked = 0;
  const result = await runWithStepUp(async () => ({ ok: false, error: "session_ended" }), async () => (asked++, true));
  assert.deepEqual(result, { ok: false, error: "session_ended" });
  assert.equal(asked, 0);
});
