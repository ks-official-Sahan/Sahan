import assert from "node:assert/strict";
import { test } from "node:test";

import { SCHEDULES } from "../../scripts/qstash-schedules.mjs";

import { catchUp, type CatchUpDeps } from "./catch-up";
import { CRON_JOBS, heldBack, OVERDUE_MS, type CronJob } from "./schedule";

const HOUR = 3_600_000;
const NOW = Date.parse("2026-12-25T12:00:00Z");

function fakes(last: Partial<Record<CronJob, number>>, options: Partial<CatchUpDeps> = {}) {
  const claimed: CronJob[] = [];
  const runs: CronJob[] = [];
  const deps: CatchUpDeps = {
    now: () => NOW,
    level: "normal",
    lastRun: async (job) => last[job] ?? null,
    claim: async (job) => (claimed.push(job), true),
    run: async (job) => (runs.push(job), true),
    ...options,
  };
  return { deps, claimed, runs };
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

test("a short budget slows the monitors, and a stop leaves only the weekly backup and cleanup", async () => {
  assert.equal(heldBack("monitors", "normal", NOW - 1, NOW), false);
  assert.equal(heldBack("monitors", "save", NOW - HOUR, NOW), true);
  assert.equal(heldBack("monitors", "save", NOW - 2 * HOUR, NOW), false);
  for (const job of ["monitors", "sign-in-links", "link-health", "token-expiry", "blog-topics", "draft-answers"] as const) {
    assert.equal(heldBack(job, "stop", null, NOW), true);
  }
  for (const job of ["backup", "audit-prune"] as const) {
    assert.equal(heldBack(job, "stop", NOW - 6 * 24 * HOUR, NOW), true);
    assert.equal(heldBack(job, "stop", NOW - 7 * 24 * HOUR, NOW), false);
  }
  const f = fakes({}, { level: "stop" });
  assert.deepEqual((await catchUp(f.deps)).ran, ["audit-prune", "backup"]);
  assert.ok(OVERDUE_MS.monitors < 2 * HOUR);
});
