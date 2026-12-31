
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
  standby: 26 * HOUR,
} as const;

export type CronJob = keyof typeof OVERDUE_MS;
export const CRON_JOBS = Object.keys(OVERDUE_MS) as CronJob[];
