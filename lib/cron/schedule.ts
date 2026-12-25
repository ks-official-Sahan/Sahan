import type { NeonLevel } from "@/lib/neon/budget";

// When each scheduled job is late, and how far apart it runs while the Neon
// budget is short. Pure, so the rules are unit tested. The schedules
// themselves are in scripts/qstash-schedules.mjs; a test keeps both lists equal.

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** A job counts as missed when its last good run is older than this. */
export const OVERDUE_MS = {
  monitors: 90 * MINUTE,
  "audit-prune": 26 * HOUR,
  "sign-in-links": 26 * HOUR,
  backup: 26 * HOUR,
  "link-health": 26 * HOUR,
  "token-expiry": 26 * HOUR,
  "blog-topics": 26 * HOUR,
  "draft-answers": 7 * DAY + 2 * HOUR,
} as const;

export type CronJob = keyof typeof OVERDUE_MS;
export const CRON_JOBS = Object.keys(OVERDUE_MS) as CronJob[];

/**
 * The shortest time between two runs of a job at each budget level. Every run
 * that reads the database keeps the Neon compute awake for five more minutes,
 * so the half-hourly monitors are most of the background cost. Infinity stops
 * a job until the level drops. At "stop" only the backup and the retention
 * cleanup still run, once a week.
 */
const MIN_GAP_MS: Record<NeonLevel, Partial<Record<CronJob, number>>> & { stop: Record<CronJob, number> } = {
  normal: {},
  save: { monitors: 110 * MINUTE },
  stop: {
    monitors: Infinity,
    "audit-prune": 6.5 * DAY,
    "sign-in-links": Infinity,
    backup: 6.5 * DAY,
    "link-health": Infinity,
    "token-expiry": Infinity,
    "blog-topics": Infinity,
    "draft-answers": Infinity,
  },
};

/** True when the job should not run now to protect the budget. */
export function heldBack(job: CronJob, level: NeonLevel, lastRun: number | null, now: number): boolean {
  const gap = MIN_GAP_MS[level][job];
  if (gap === undefined) return false;
  return gap === Infinity || (lastRun !== null && now - lastRun < gap);
}
