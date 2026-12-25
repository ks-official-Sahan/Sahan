import assert from "node:assert/strict";
import { test } from "node:test";

import { claimDailyReply } from "./daily-limit";

const NOW = new Date("2026-12-23T23:59:59.000Z");

test("passes the limit and the time to the count, and returns its answer", async () => {
  const calls: unknown[] = [];
  const repo = (answer: boolean) => ({ today: async () => 0, claim: async (limit: number, now: Date) => (calls.push([limit, now]), answer) });
  assert.equal(await claimDailyReply(500, repo(true), NOW), true);
  assert.equal(await claimDailyReply(3, repo(false), NOW), false);
  assert.deepEqual(calls, [[500, NOW], [3, NOW]]);
});

test("a count that cannot be read gives no AI reply", async () => {
  const repo = { today: async () => 0, claim: async (): Promise<boolean> => { throw new Error("db down"); } };
  assert.equal(await claimDailyReply(500, repo, NOW), false);
});
