import assert from "node:assert/strict";
import { test } from "node:test";

import { BUSY_TRIES, MAX_STEPS, moved, writeTopic, type StepAnswer } from "./queue";

test("a move gives the new order and the topic it now stands before", () => {
  assert.deepEqual(moved(["a", "b", "c"], 2, 0), { ids: ["c", "a", "b"], beforeId: "a" });
  assert.deepEqual(moved(["a", "b", "c"], 0, 1), { ids: ["b", "a", "c"], beforeId: "c" });
  assert.deepEqual(moved(["a", "b", "c"], 0, 2), { ids: ["b", "c", "a"], beforeId: null });
  for (const [from, to] of [[0, 0], [0, -1], [2, 3], [-1, 0]] as const) assert.equal(moved(["a", "b", "c"], from, to), null);
});

function run(answers: StepAnswer[], stopAfter = Infinity) {
  const progress: number[] = [];
  let steps = 0;
  let waits = 0;
  const end = writeTopic(async () => answers[Math.min(steps++, answers.length - 1)]!, {
    onProgress: (done) => void progress.push(done),
    wait: async () => void waits++,
    stopped: () => steps >= stopAfter,
  });
  return end.then((result) => ({ result, progress, steps, waits }));
}

test("steps are asked for until the draft is ready", async () => {
  const { result, progress } = await run([{ status: "continue", done: 0, total: 1 }, { status: "busy" }, { status: "continue", done: 1, total: 1 }, { status: "ready", postId: "p" }]);
  assert.deepEqual(result, { status: "ready", postId: "p" });
  assert.deepEqual(progress, [0, 1]);
});

test("a failure or an error ends at once, and leaving the page asks for nothing more", async () => {
  assert.equal((await run([{ status: "failed", error: "x" }])).steps, 1);
  assert.equal((await run([{ status: "error", error: "x" }])).steps, 1);
  const left = await run([{ status: "continue", done: 0, total: 9 }], 2);
  assert.equal(left.result, null);
  assert.equal(left.steps, 2);
});

test("it gives up when it stays busy or never ends", async () => {
  const busy = await run([{ status: "busy" }]);
  assert.deepEqual(busy.result, { status: "busy" });
  assert.equal(busy.steps, BUSY_TRIES);
  const endless = await run([{ status: "continue", done: 0, total: 1 }]);
  assert.equal(endless.result?.status, "error");
  assert.equal(endless.steps, MAX_STEPS);
});
