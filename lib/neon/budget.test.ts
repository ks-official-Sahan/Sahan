import assert from "node:assert/strict";
import { test } from "node:test";

import { NEON_FREE, neonBudget, neonUsageSchema, type NeonUsage } from "./budget";

const usage = (compute: number, transfer = 0, storage = 0): NeonUsage => ({
  computeSeconds: compute * NEON_FREE.computeSeconds,
  transferBytes: transfer * NEON_FREE.transferBytes,
  storageBytes: storage * NEON_FREE.storageBytes,
  periodStart: "2026-12-01T00:00:00Z",
  periodEnd: "2027-01-01T00:00:00Z",
});
const day = (n: number) => Date.parse("2026-12-01T00:00:00Z") + n * 86_400_000;
const level = (value: NeonUsage, at: number) => neonBudget(value, at).level;

test("on pace is normal; ahead of pace saves early", () => {
  assert.equal(level(usage(0.4), day(20)), "normal");
  assert.equal(level(usage(0.4), day(8)), "save");
  // A busy first day alone does not trip it.
  assert.equal(level(usage(0.2), day(1)), "normal");
});

test("70% saves and 80% stops, for compute or transfer alike", () => {
  assert.equal(level(usage(0.7), day(30)), "save");
  assert.equal(level(usage(0.1, 0.72), day(30)), "save");
  assert.equal(level(usage(0.79), day(31)), "save");
  assert.equal(level(usage(0.8), day(31)), "stop");
  assert.equal(level(usage(0, 0.95), day(31)), "stop");
});

test("full storage is reported and does not slow the site down", () => {
  const budget = neonBudget(usage(0.1, 0.1, 0.99), day(20));
  assert.equal(budget.level, "normal");
  assert.equal(Math.round(budget.used.storage * 100), 99);
});

test("a report with missing or negative numbers is refused", () => {
  assert.equal(neonUsageSchema.safeParse(usage(0.5)).success, true);
  assert.equal(neonUsageSchema.safeParse({ ...usage(0.5), computeSeconds: null }).success, false);
  assert.equal(neonUsageSchema.safeParse({ ...usage(0.5), transferBytes: -1 }).success, false);
});
