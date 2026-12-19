import assert from "node:assert/strict";
import { test } from "node:test";

import { usageBars } from "./usage-chart";

const DAY_MS = 86_400_000;
// Window starts 2026-12-01 UTC; nowMs is 2026-12-03 12:00 UTC, so 3 days.
const since = Date.UTC(2026, 11, 1, 12);
const row = (day: string, ok: number, limited: number, failed: number) => ({ day: new Date(`${day}T00:00:00.000Z`), ok, limited, failed });

test("zero-fills missing days and keeps oldest-first order", () => {
  const bars = usageBars([row("2026-12-03", 5, 1, 0)], since, 3);
  assert.deepEqual(bars, [
    { day: "2026-12-01", ok: 0, limited: 0, failed: 0 },
    { day: "2026-12-02", ok: 0, limited: 0, failed: 0 },
    { day: "2026-12-03", ok: 5, limited: 1, failed: 0 },
  ]);
});

test("length equals days, one entry per UTC day", () => {
  assert.equal(usageBars([], since, 30).length, 30);
  const bars = usageBars([], since, 30);
  assert.equal(bars[0].day, "2026-12-01");
  assert.equal(bars[29].day, "2026-12-30");
  assert.equal(new Date(Date.UTC(2026, 11, 1) + 29 * DAY_MS).toISOString().slice(0, 10), "2026-12-30");
});

test("a row outside the window is ignored", () => {
  const bars = usageBars([row("2026-11-30", 9, 9, 9), row("2026-12-02", 2, 0, 1), row("2026-12-31", 7, 7, 7)], since, 3);
  assert.deepEqual(
    bars.map((bar) => [bar.ok, bar.limited, bar.failed]),
    [
      [0, 0, 0],
      [2, 0, 1],
      [0, 0, 0],
    ],
  );
});
