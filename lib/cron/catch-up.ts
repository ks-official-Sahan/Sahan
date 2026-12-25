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
}

/** No job starts after this long; the next call continues. A job stops within 60 s, so one that starts late still fits the route's 300 s. */
const START_BUDGET_MS = 230_000;

const attempt = (deps: CatchUpDeps, job: CronJob) => deps.run(job).catch(() => false);

/** One job after another, so a catch-up never competes with itself for the database. */
export async function catchUp(deps: CatchUpDeps): Promise<CatchUpResult> {
  const result: CatchUpResult = { ran: [], failed: [], stopped: [] };
  const started = deps.now();
  const last = await Promise.all(CRON_JOBS.map((job) => deps.lastRun(job)));

  for (const [index, job] of CRON_JOBS.entries()) {
    const at = last[index];
    // Fresh in Redis: the database is not asked, so it can stay asleep.
    if (at !== null && started - at <= OVERDUE_MS[job]) continue;
    if (heldBack(job, deps.level, at, started)) continue;
    if (deps.now() - started > START_BUDGET_MS) break;
    if (!(await deps.claim(job, OVERDUE_MS[job]))) continue;
    if (at !== null) result.stopped.push(job);
    // Tried twice, then left until it is late again: a job that keeps failing must not run every hour.
    const ok = (await attempt(deps, job)) || (await attempt(deps, job));
    (ok ? result.ran : result.failed).push(job);
  }
  return result;
}
