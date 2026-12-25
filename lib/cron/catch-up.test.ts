import assert from "node:assert/strict";
import { test } from "node:test";

import { SCHEDULES } from "../../scripts/qstash-schedules.mjs";

import { catchUp, type CatchUpDeps } from "./catch-up";
import { CRON_JOBS, OVERDUE_MS, type CronJob } from "./schedule";

const HOUR = 3_600_000;
const NOW = Date.parse("2026-12-25T12:00:00Z");

function fakes(last: Partial<Record<CronJob, number>>, options: Partial<CatchUpDeps> = {}) {
  const claimed: CronJob[] = [];
  const runs: CronJob[] = [];
  const drained: number[] = [];
  const deps: CatchUpDeps = {
    now: () => NOW,
    lastRun: async (job) => last[job] ?? null,
    claim: async (job) => (claimed.push(job), true),
    run: async (job) => (runs.push(job), true),
    drain: async (budgetMs) => void drained.push(budgetMs),
    ...options,
  };
  return { deps, claimed, runs, drained };
}
const allFresh = Object.fromEntries(CRON_JOBS.map((job) => [job, NOW - 60_000])) as Record<CronJob, number>;

test("every QStash schedule has a late limit, and nothing else does", () => {
  assert.deepEqual(SCHEDULES.map((s: { path: string }) => s.path.replace("/api/cron/", "")).sort(), [...CRON_JOBS].sort());
});

test("when every job ran on time, the database is not asked and nothing runs", async () => {
  const f = fakes(allFresh);
  assert.deepEqual(await catchUp(f.deps), { ran: [], failed: [], stopped: [], more: false });
  assert.deepEqual(f.claimed, []);
});

test("a late job runs, and counts as stopped only when it ran before", async () => {
  const f = fakes({ ...allFresh, backup: NOW - 27 * HOUR });
  assert.deepEqual(await catchUp(f.deps), { ran: ["backup"], failed: [], stopped: ["backup"], more: false });
  const first = await catchUp(fakes({}).deps);
  assert.deepEqual(first.ran, CRON_JOBS);
  assert.deepEqual(first.stopped, []);
});

test("a job the database says is on time does not run", async () => {
  const f = fakes({}, { claim: async () => false });
  assert.deepEqual((await catchUp(f.deps)).ran, []);
  assert.deepEqual(f.runs, []);
});

test("a failing job is tried twice and does not stop the others", async () => {
  let tries = 0;
  const f = fakes({ ...allFresh, backup: 0, "token-expiry": 0 }, {
    run: async (job) => {
      if (job !== "backup") return true;
      tries += 1;
      throw new Error("bucket");
    },
  });
  const result = await catchUp(f.deps);
  assert.equal(tries, 2);
  assert.deepEqual([result.ran, result.failed], [["token-expiry"], ["backup"]]);
});

test("one slow job fills a call, and the next calls run the rest, longest wait first", async () => {
  let clock = NOW;
  const last: Partial<Record<CronJob, number>> = { ...allFresh, monitors: NOW - 2 * HOUR, backup: NOW - 30 * HOUR, "token-expiry": NOW - 40 * HOUR };
  const f = fakes(last, { now: () => clock });
  f.deps.run = async (job) => ((clock += 50_000), (last[job] = clock), true);
  assert.deepEqual(await catchUp(f.deps), { ran: ["token-expiry"], failed: [], stopped: ["token-expiry", "backup", "monitors"], more: true });
  assert.deepEqual((await catchUp(f.deps)).ran, ["backup"]);
  assert.deepEqual(await catchUp(f.deps), { ran: ["monitors"], failed: [], stopped: ["monitors"], more: false });
});

test("a job that failed slowly is not tried again in the same call", async () => {
  let clock = NOW;
  let tries = 0;
  const f = fakes({ ...allFresh, backup: 0 }, { now: () => clock });
  f.deps.run = async () => ((clock += 50_000), (tries += 1), false);
  assert.deepEqual((await catchUp(f.deps)).failed, ["backup"]);
  assert.equal(tries, 1);
});

test("a database failure reaches the caller", async () => {
  await assert.rejects(catchUp(fakes({}, { claim: async () => { throw new Error("read ECONNRESET"); } }).deps), /ECONNRESET/);
});


test("the queue is saved when the level is back to normal, and only then", async () => {
  const usual = fakes(allFresh);
  await catchUp(usual.deps);
  assert.deepEqual(usual.drained, []);

  const back = fakes(allFresh);
  await catchUp(back.deps, true);
  assert.deepEqual([back.drained, back.claimed], [[20_000], []]);
});

test("after a slow job the queue gets only the time that is left", async () => {
  let clock = NOW;
  const f = fakes({ ...allFresh, backup: 0 }, { now: () => clock });
  f.deps.run = async () => ((clock += 45_000), true);
  await catchUp(f.deps, true);
  assert.deepEqual(f.drained, [5_000]);
});
