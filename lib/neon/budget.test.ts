import assert from "node:assert/strict";
import { test } from "node:test";

import { getSettingDefault, type DatabaseLimits } from "@/lib/settings/schema";

import { HOLD_AT, NEON_FREE, neonBudget, type NeonUsage } from "./budget";

const DAY = 86_400_000;
const START = Date.parse("2026-12-01T00:00:00.000Z");
const END = Date.parse("2026-12-31T00:00:00.000Z");
const NOW = START + 15 * DAY;

/** Save at 60%, stop at 80%, no pace rule: valid whatever the highest allowed setting is. */
const LIMITS: DatabaseLimits = {
  ...getSettingDefault("database.limits"),
  pace: false,
  compute: { enabled: true, savePercent: 60, stopPercent: 80 },
  transfer: { enabled: true, savePercent: 60, stopPercent: 80 },
};

const usage = (shares: { compute?: number; transfer?: number; storage?: number }): NeonUsage => ({
  computeSeconds: (shares.compute ?? 0) * NEON_FREE.computeSeconds,
  transferBytes: (shares.transfer ?? 0) * NEON_FREE.transferBytes,
  storageBytes: (shares.storage ?? 0) * NEON_FREE.storageBytes,
  periodStart: new Date(START).toISOString(),
  periodEnd: new Date(END).toISOString(),
});

const budget = (shares: Parameters<typeof usage>[0], limits = LIMITS, now = NOW, at = NOW) => neonBudget({ usage: usage(shares), at }, limits, now);

test("the level follows the save and stop settings, for compute time and for data transfer", () => {
  assert.equal(budget({ compute: 0.59, transfer: 0.59 }).level, "normal");
  assert.equal(budget({ compute: 0.6 }).level, "save");
  assert.equal(budget({ transfer: 0.79 }).level, "save");
  assert.equal(budget({ compute: 0.8 }).level, "stop");
  // The higher of the two decides.
  assert.equal(budget({ compute: 0.6, transfer: 0.8 }).level, "stop");
});

test("a limit that is switched off never triggers, and never holds", () => {
  const off: DatabaseLimits = { ...LIMITS, compute: { ...LIMITS.compute, enabled: false } };
  const result = budget({ compute: 0.99 }, off);
  assert.equal(result.level, "normal");
  assert.equal(result.hold, false);
  // The other limit still counts.
  assert.equal(budget({ compute: 0.99, transfer: 0.8 }, off).level, "stop");
});

test("storage only warns", () => {
  const full = budget({ storage: LIMITS.storage.warnPercent / 100 });
  assert.equal(full.storageFull, true);
  assert.equal(full.level, "normal");
  assert.equal(budget({ storage: LIMITS.storage.warnPercent / 100 - 0.01 }).storageFull, false);
  assert.equal(budget({ storage: 1 }, { ...LIMITS, storage: { ...LIMITS.storage, enabled: false } }).storageFull, false);
});

test("the hold starts at 95% whatever the stop setting says", () => {
  assert.equal(HOLD_AT, 0.95);
  assert.equal(budget({ compute: 0.949 }).hold, false);
  assert.equal(budget({ compute: 0.95 }).hold, true);
  assert.equal(budget({ transfer: 0.95 }).hold, true);
  // The lowest stop setting moves "stop", not the hold.
  const early: DatabaseLimits = { ...LIMITS, compute: { enabled: true, savePercent: 10, stopPercent: 11 } };
  assert.deepEqual([budget({ compute: 0.5 }, early).level, budget({ compute: 0.5 }, early).hold], ["stop", false]);
});

test("a report from a period that has ended is ignored", () => {
  const result = budget({ compute: 0.99, transfer: 0.99 }, LIMITS, END);
  assert.equal(result.level, "normal");
  assert.equal(result.hold, false);
});

test("save lapses two days after the last report, stop holds to the end of the period", () => {
  const at = NOW - 3 * DAY;
  assert.equal(budget({ compute: 0.7 }, LIMITS, NOW, at).level, "normal");
  assert.equal(budget({ compute: 0.7 }, LIMITS, NOW, NOW - DAY).level, "save");
  assert.equal(budget({ compute: 0.85 }, LIMITS, NOW, at).level, "stop");
});

test("the pace rule saves early only after a third is used", () => {
  const paced: DatabaseLimits = { ...LIMITS, pace: true };
  const early = START + 3 * DAY;
  // 40% used after a tenth of the month: it would not last.
  assert.equal(budget({ compute: 0.4 }, paced, early, early).level, "save");
  assert.equal(budget({ compute: 0.4 }, LIMITS, early, early).level, "normal");
  // A busy first day below a third does not count.
  assert.equal(budget({ compute: 0.3 }, paced, early, early).level, "normal");
});
