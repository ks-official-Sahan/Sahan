import { z } from "zod";

// How much of the Neon free plan a project has used this month, and what the
// site does about it. Neon suspends the compute when the monthly compute time
// or data transfer runs out, and every page that needs the database fails
// until the next period. Pure: the numbers come from the watchdog workflow
// (.github/workflows/watchdog.yml), the saved level is in ./level.ts.

/** Neon Free, for each project and month (neon.com/docs/introduction/plans, read 2026-12-25). */
export const NEON_FREE = {
  computeSeconds: 100 * 3600,
  transferBytes: 5_000_000_000,
  storageBytes: 1_000_000_000,
} as const;

const amount = z.number().finite().nonnegative();

/** What the workflow reports. compute_time_seconds is already weighted by compute size. */
export const neonUsageSchema = z.object({
  computeSeconds: amount,
  transferBytes: amount,
  storageBytes: amount,
  periodStart: z.iso.datetime({ offset: true }),
  periodEnd: z.iso.datetime({ offset: true }),
});
export type NeonUsage = z.infer<typeof neonUsageSchema>;

export type NeonLevel = "normal" | "save" | "stop";

export interface NeonBudget {
  level: NeonLevel;
  /** Share of each limit used so far, 1 = all of it. */
  used: { compute: number; transfer: number; storage: number };
}

const DAY_MS = 86_400_000;

/**
 * "save" from 70% used, or earlier when the pace would run out before the
 * period ends (counted only after a third is used, so a busy first day does
 * not trip it). "stop" from 80%: visitors and jobs leave the database alone
 * and the last fifth is kept for the admin (./rest.ts). Storage never suspends the compute, so it
 * is reported and does not slow anything down.
 */
export function neonBudget(usage: NeonUsage, now: number): NeonBudget {
  const used = {
    compute: usage.computeSeconds / NEON_FREE.computeSeconds,
    transfer: usage.transferBytes / NEON_FREE.transferBytes,
    storage: usage.storageBytes / NEON_FREE.storageBytes,
  };
  const worst = Math.max(used.compute, used.transfer);
  const start = Date.parse(usage.periodStart);
  const length = Math.max(Date.parse(usage.periodEnd) - start, DAY_MS);
  const elapsed = Math.min(Math.max(now - start, DAY_MS), length) / length;
  const level = worst >= 0.8 ? "stop" : worst >= 0.7 || (worst >= 1 / 3 && worst / elapsed > 1) ? "save" : "normal";
  return { level, used };
}
