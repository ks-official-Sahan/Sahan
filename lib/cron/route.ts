import "server-only";

import { kv } from "@/lib/cache/redis";
import { repos } from "@/lib/data";
import { log } from "@/lib/log";
import { readNeonLevel } from "@/lib/neon/level";

import { isValidCronSecret } from "./auth";
import { heldBack, type CronJob } from "./schedule";

// What every scheduled /api/cron/* route shares: the secret check, the Neon
// budget check, and the record of the last good run that /api/cron/catch-up
// reads to find jobs the scheduler missed.

const lastRunKey = (job: CronJob) => `cron:last:${job}`;
/** The clock row in health_state, for when Redis lost its copy. */
const clockKey = (job: CronJob) => `cron:${job}`;
const LAST_RUN_TTL_SECONDS = 40 * 86_400;

/** When the job last finished well, from Redis. Null when unknown. */
export async function lastRun(job: CronJob): Promise<number | null> {
  const value = await kv.get<number>(lastRunKey(job)).catch(() => null);
  return typeof value === "number" ? value : null;
}

/** Never throws: a job that ran must not be reported as failed because its record was not written. */
async function recordRun(job: CronJob): Promise<void> {
  const now = new Date();
  const results = await Promise.allSettled([
    kv.set(lastRunKey(job), now.getTime(), { ttlSeconds: LAST_RUN_TTL_SECONDS }),
    repos.healthState.claimClock(clockKey(job), now, 0),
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

/** Wraps a scheduled job as its route handler. `run` answers 2xx only when the job did its work. */
export function cronRoute(job: CronJob, run: () => Promise<Response>): (request: Request) => Promise<Response> {
  return async (request) => {
    if (!isValidCronSecret(request.headers.get("authorization"), process.env.CRON_SECRET)) {
      return new Response(null, { status: 401 });
    }
    const [level, last] = await Promise.all([readNeonLevel(), lastRun(job)]);
    // 200, so the scheduler does not retry it.
    if (heldBack(job, level, last, Date.now())) return Response.json({ skipped: true, reason: "database budget" });
    const response = await run();
    if (response.ok) await recordRun(job);
    return response;
  };
}
