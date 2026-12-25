import "server-only";

import { kv } from "@/lib/cache/redis";
import { repos } from "@/lib/data";
import { log } from "@/lib/log";
import { drainOutbox } from "@/lib/neon/outbox";
import { databaseOnHold } from "@/lib/neon/rest";

import { isValidCronSecret } from "./auth";
import type { CronJob } from "./schedule";

// What every scheduled /api/cron/* route shares: the secret check, the hold
// at the very end of the Neon free plan, the record of the last good run that /api/cron/catch-up
// reads to find jobs the scheduler missed, and the saving of the write queue (lib/neon/outbox.ts)
// once a job has woken the database anyway.

const lastRunKey = (job: CronJob) => `cron:last:${job}`;
/** The clock row in health_state, for when Redis lost its copy. */
const clockKey = (job: CronJob) => `cron:${job}`;
const LAST_RUN_TTL_SECONDS = 40 * 86_400;

/** When the job last finished well, from Redis. Null when unknown. */
export async function lastRun(job: CronJob): Promise<number | null> {
  const value = await kv.get<number>(lastRunKey(job)).catch(() => null);
  return typeof value === "number" ? value : null;
}

/**
 * Never throws: a job that ran must not be reported as failed because its record was not written.
 * A quiet run is recorded in Redis only: the clock row would wake the database it left asleep.
 */
async function recordRun(job: CronJob, quiet: boolean): Promise<void> {
  const now = new Date();
  const results = await Promise.allSettled([
    kv.set(lastRunKey(job), now.getTime(), { ttlSeconds: LAST_RUN_TTL_SECONDS }),
    quiet ? null : repos.healthState.claimClock(clockKey(job), now, 0),
  ]);
  for (const result of results) if (result.status === "rejected") log.warn("cron run not recorded", { job, error: String(result.reason) });
}

/**
 * Asks the database whether the job is late, and takes it when it is. "No"
 * goes back into Redis, so the next call does not wake the database for it.
 */
export async function claimLateRun(job: CronJob, overdueMs: number): Promise<boolean> {
  const now = new Date();
  if (await repos.healthState.claimClock(clockKey(job), now, overdueMs)) return true;
  await kv.set(lastRunKey(job), now.getTime(), { ttlSeconds: LAST_RUN_TTL_SECONDS });
  return false;
}

const ON_HOLD = { skipped: true, reason: "database on hold" };

/** The answer of a cron route outside the schedule while the database is on hold, else null. 200, so the caller does not retry. */
export const holdAnswer = async (): Promise<Response | null> => ((await databaseOnHold()) ? Response.json(ON_HOLD) : null);

/** A job and the queue share the 60 seconds of a function; this much is kept back for the answer. */
const ROUTE_BUDGET_MS = 50_000;
const DRAIN_MAX_MS = 20_000;
/** Too little time left to save anything: the next job does it. */
const DRAIN_MIN_MS = 1_000;

/** What a job tells its route. */
export interface CronPass {
  /** The run left the database asleep: its record stays in Redis and the queue waits. */
  quiet(): void;
}

export interface CronDeps {
  now(): number;
  onHold(): Promise<boolean>;
  record(job: CronJob, quiet: boolean): Promise<void>;
  drain(budgetMs: number): Promise<unknown>;
}

const live: CronDeps = { now: Date.now, onHold: () => databaseOnHold(), record: recordRun, drain: drainOutbox };

/**
 * Saves the write queue in the time a job left, for a route that just used the database.
 * `startedAt` is when the handler began. Never on hold, and never throws.
 */
export async function drainAfter(startedAt: number, deps: Pick<CronDeps, "now" | "onHold" | "drain"> = live): Promise<void> {
  try {
    if (await deps.onHold()) return;
    const budgetMs = Math.min(DRAIN_MAX_MS, ROUTE_BUDGET_MS - (deps.now() - startedAt));
    if (budgetMs >= DRAIN_MIN_MS) await deps.drain(budgetMs);
  } catch (error) {
    log.warn("database queue: not saved after the job", { error: String(error) });
  }
}

/** Wraps a scheduled job as its route handler. `run` answers 2xx only when the job did its work. */
export function cronRoute(job: CronJob, run: (pass: CronPass) => Promise<Response>, deps: CronDeps = live): (request: Request) => Promise<Response> {
  return async (request) => {
    if (!isValidCronSecret(request.headers.get("authorization"), process.env.CRON_SECRET)) {
      return new Response(null, { status: 401 });
    }
    const startedAt = deps.now();
    // Every job runs at every usage level. Only the hold stops one, and the monitors decide that themselves:
    // their checks and alerts need no database.
    if (job !== "monitors" && (await deps.onHold())) return Response.json(ON_HOLD);
    let quiet = false;
    const response = await run({ quiet: () => void (quiet = true) });
    if (!response.ok) return response;
    await deps.record(job, quiet);
    // The database is awake now, so what waited in the queue is saved with it.
    if (!quiet) await drainAfter(startedAt, deps);
    return response;
  };
}
