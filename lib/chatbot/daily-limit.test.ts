import assert from "node:assert/strict";
import { test } from "node:test";

import { plantDatabase, plantStores, setNeonLevel, setRedisDegraded } from "@/lib/neon/test-fakes";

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

// While the database rests or does not answer: the count is kept in Redis (lib/neon).

/** A repository that counts what it is asked, starting from `today` replies. */
function countingRepo(today: number, claim: () => Promise<boolean> = async () => true) {
  const asked = { today: 0, claim: 0 };
  return { asked, repo: { today: async () => ((asked.today += 1), today), claim: () => ((asked.claim += 1), claim()) } };
}

test("while the database rests, Redis counts up to the limit and then refuses", async () => {
  const { redis, kv } = plantStores();
  const database = plantDatabase();
  await setNeonLevel("stop");
  const day = new Date("2026-11-02T10:00:00.000Z");
  // Four replies were given before the rest began; the limit is six.
  const { asked, repo } = countingRepo(4);

  assert.equal(await claimDailyReply(6, repo, day), true);
  const before = kv.commands + redis.commands;
  assert.equal(await claimDailyReply(6, repo, day), true);
  // The count it started from, the shared counter with its expiry, and the queue.
  assert.equal(kv.commands + redis.commands - before, 4);
  assert.equal(await claimDailyReply(6, repo, day), false);
  assert.equal(await claimDailyReply(6, repo, day), false);

  assert.deepEqual(asked, { today: 1, claim: 0 }, "the database was read once and never written");
  assert.deepEqual(database.statements, []);
  // The admin's count catches up from the queue: one item for each reply given.
  assert.equal(redis.values("outbox").length, 2);
  // Another day starts from its own count.
  assert.equal(await claimDailyReply(6, countingRepo(0).repo, new Date("2026-11-03T00:00:01.000Z")), true);
});

test("a database that does not answer hands the count to Redis", async () => {
  plantStores();
  plantDatabase();
  await setNeonLevel("normal");
  const day = new Date("2026-11-04T10:00:00.000Z");
  const down = async (): Promise<never> => {
    throw Object.assign(new Error("Can't reach database server"), { code: "P1001" });
  };
  const repo = { today: down, claim: down };
  // Nobody knows today's count, so it starts at zero rather than refusing everyone.
  assert.equal(await claimDailyReply(2, repo, day), true);
  assert.equal(await claimDailyReply(2, repo, day), true);
  assert.equal(await claimDailyReply(2, repo, day), false);
});

test("when Redis is degraded too, the database counts after all", async () => {
  const { redis } = plantStores();
  plantDatabase();
  await setNeonLevel("stop");
  // The level was read before Redis went away; memory would count for this instance alone.
  assert.equal(await claimDailyReply(5, countingRepo(0).repo, new Date("2026-11-05T10:00:00.000Z")), true);
  setRedisDegraded(true);
  const day = new Date("2026-11-06T10:00:00.000Z");
  const full = countingRepo(0, async () => false);
  assert.equal(await claimDailyReply(5, full.repo, day), false);
  assert.equal(full.asked.claim, 1);
  const open = countingRepo(0, async () => true);
  assert.equal(await claimDailyReply(5, open.repo, day), true);
  assert.equal(open.asked.claim, 1);
  assert.equal(redis.values("outbox").length, 1, "nothing more was queued: the database took the count itself");
  setRedisDegraded(false);
});
