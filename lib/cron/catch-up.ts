import type { NeonLevel } from "@/lib/neon/budget";

import { CRON_JOBS, heldBack, OVERDUE_MS, type CronJob } from "./schedule";

// Runs the jobs the scheduler missed. QStash sends every job on time; when it
// is down, over its limit or suspended, this is called by callers that do not
// depend on it (docs/admin.md, "When the scheduler fails").

export interface CatchUpDeps {
  now(): number;
  level: NeonLevel;
  /** Last good run from Redis, or null when unknown. */
  lastRun(job: CronJob): Promise<number | null>;
  /** Asks the database: true, and claimed, when the job last ran before `overdueMs` ago. */
  claim(job: CronJob, overdueMs: number): Promise<boolean>;
  /** True when the job did its work. */
  run(job: CronJob): Promise<boolean>;
}

export interface CatchUpResult {
  ran: CronJob[];
  failed: CronJob[];
  /** Jobs that ran before and then stopped: the scheduler is failing. A first deploy has none. */
  stopped: CronJob[];
  /** True when late jobs are left: the caller calls again. */
  more: boolean;
}

/**
 * The route may run 60 s and the backup alone may take 50 s, so after the first
 * job another one, or a second try, starts only this early. The next call continues.
 */
const START_BUDGET_MS = 5_000;

const attempt = (deps: CatchUpDeps, job: CronJob) => deps.run(job).catch(() => false);

/** One job after another, so a catch-up never competes with itself for the database. */
export async function catchUp(deps: CatchUpDeps): Promise<CatchUpResult> {
  const result: CatchUpResult = { ran: [], failed: [], stopped: [], more: false };
  const started = deps.now();
  const early = () => deps.now() - started <= START_BUDGET_MS;
  const last = await Promise.all(CRON_JOBS.map(async (job) => ({ job, at: await deps.lastRun(job) })));
  // The one that waited longest first: a frequent job must not keep the others out.
  last.sort((a, b) => (a.at ?? 0) - (b.at ?? 0));

  for (const { job, at } of last) {
    // Fresh in Redis: the database is not asked, so it can stay asleep.
    if (at !== null && started - at <= OVERDUE_MS[job]) continue;
    if (heldBack(job, deps.level, at, started)) continue;
    if (result.ran.length + result.failed.length > 0 && !early()) {
      result.more = true;
      if (at !== null) result.stopped.push(job);
      continue;
    }
    if (!(await deps.claim(job, OVERDUE_MS[job]))) continue;
    if (at !== null) result.stopped.push(job);
    // Tried twice when the first try failed fast, then left until it is late again: a job that keeps failing must not run every hour.
    const ok = (await attempt(deps, job)) || (early() && (await attempt(deps, job)));
    (ok ? result.ran : result.failed).push(job);
  }
  return result;
}
