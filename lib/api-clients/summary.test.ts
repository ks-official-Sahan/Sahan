import assert from "node:assert/strict";
import { test } from "node:test";

import { clientUsage, fleetUsage, requestTotal } from "./summary";

const DAY = 86_400_000;
const since = Date.UTC(2026, 11, 1);
const row = (offset: number, ok: number, limited = 0, failed = 0) => ({ day: new Date(since + offset * DAY), ok, limited, failed });

test("clientUsage totals the window and fills quiet days with zero", () => {
  const usage = clientUsage([row(0, 3, 1), row(2, 5, 0, 2)], since, 4);
  assert.deepEqual(usage.counts, { ok: 8, limited: 1, failed: 2 });
  assert.deepEqual(usage.trend, [4, 0, 7, 0]);
  assert.equal(requestTotal(usage.counts), 11);
});

test("fleetUsage counts active clients and the latest use across all of them", () => {
  const clients = [
    { id: "a", lastUsedAt: new Date(since + DAY) },
    { id: "b", lastUsedAt: null },
    { id: "c", lastUsedAt: new Date(since + 3 * DAY) },
  ];
  const usage = new Map([
    ["a", [row(0, 2)]],
    ["c", [row(1, 0, 0, 1)]],
  ]);
  const fleet = fleetUsage(clients, usage);
  assert.deepEqual(fleet, { clients: 3, counts: { ok: 2, limited: 0, failed: 1 }, active: 2, lastUsedAt: new Date(since + 3 * DAY) });
});

test("fleetUsage with no clients is all zero", () => {
  assert.deepEqual(fleetUsage([], new Map()), { clients: 0, counts: { ok: 0, limited: 0, failed: 0 }, active: 0, lastUsedAt: null });
});
