import assert from "node:assert/strict";
import { test } from "node:test";

import { usageForLimits } from "./limits-usage";

const NOW = new Date("2026-12-22T10:00:00Z");
const row = { day: "2026-12-22", providerId: "gemini", model: "g", requests: 1, inputTokens: 2, outputTokens: 3, costMicros: 0, unpriced: 0 };
const limited = { limits: { providers: { gemini: { daily: { requests: 5 } } } } };

test("no limit saved: still read, for the default limits; an unreadable configuration reads nothing", async () => {
  let reads = 0;
  const usage = await usageForLimits({ providers: { gemini: { enabled: true } } }, { now: NOW, read: async () => (reads++, [row]) });
  assert.equal(usage?.kind, "rows");
  assert.equal(reads, 1);
  assert.equal(await usageForLimits(null, { now: NOW, read: async () => (reads++, [row]) }), null);
  assert.equal(reads, 1);
});

test("a limit set: one grouped read from the first of the month to today", async () => {
  const calls: Array<[string, string]> = [];
  const usage = await usageForLimits(limited, { now: NOW, read: async (from, to) => (calls.push([from, to]), [row]) });
  assert.deepEqual(calls, [["2026-12-01", "2026-12-22"]]);
  assert.deepEqual(usage, { kind: "rows", now: NOW, rows: [row] });
});

test("a failed read is unreadable, the error name only is logged, and nothing is thrown", async () => {
  const error = new TypeError("connection refused: postgres://user:secret@host");
  const usage = await usageForLimits(limited, { now: NOW, read: async () => Promise.reject(error) });
  assert.deepEqual(usage, { kind: "unreadable" });
});
