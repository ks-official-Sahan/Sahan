import assert from "node:assert/strict";
import { test } from "node:test";

process.env.AUTH_SECRET ??= "test-only-secret-test-only-secret-1234";

const DEC = "2026-12-01T00:00:00Z";
const JAN = "2027-01-01T00:00:00Z";

test("the queue is saved when a new period starts or the level comes down, not on every report", async () => {
  const { backToNormal } = await import("./level");
  const normal = { level: "normal", hold: false, periodStart: DEC } as const;
  // An ended period already reads as "normal", so the new start is what tells.
  assert.equal(backToNormal(normal, { ...normal, periodStart: JAN }), true);
  assert.equal(backToNormal({ ...normal, level: "stop" }, normal), true);
  assert.equal(backToNormal({ ...normal, level: "stop", hold: true }, normal), true);
  assert.equal(backToNormal(normal, normal), false);
  assert.equal(backToNormal({ ...normal, periodStart: null }, normal), false);
  assert.equal(backToNormal({ ...normal, level: "save" }, { ...normal, level: "stop" }), false);
  assert.equal(backToNormal({ ...normal, level: "stop" }, { ...normal, hold: true }), false);
});
