import { z } from "zod";

import type { DatabaseLimits } from "@/lib/settings/schema";

// How much of the Neon free plan a project has used this month, and what the
// site does about it. Neon suspends the compute when the monthly compute time
// or data transfer runs out, and every page that needs the database fails
// until the next period. Pure: the numbers come from the watchdog workflow
// (.github/workflows/watchdog.yml), the limits from the "database.limits"
// setting.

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
  /** Storage passed its warning level. */
  storageFull: boolean;
  /**
   * A switched-on limit is nearly gone (HOLD_AT). At 100% Neon suspends the
   * database for everyone, the admin included, so from here the scheduled work
   * that needs it waits and the queue is not emptied until the period ends.
   */
  hold: boolean;
}

/** Fixed on purpose: the last reserve is for the owner, and no setting may spend it. */
export const HOLD_AT = 0.95;

/** One usage report and when it came in. */
export interface UsageReport {
  usage: NeonUsage;
  at: number;
}

const DAY_MS = 86_400_000;
/** "save" lapses this long after the last report, so a stopped workflow cannot hold the site back for long. */
const REPORT_VALID_MS = 2 * DAY_MS;

/**
 * "stop" once compute time or data transfer passed its stop level: visitors and
 * jobs use their fallbacks and the rest is kept for the admin and the queue
 * (./rest.ts). "save" from the lower level, or earlier when the pace would run
 * out before the period ends (counted only after a third is used, so a busy
 * first day does not trip it). Usage only grows within a period, so "stop"
 * holds to its end even when the reports stop.
 */
export function neonBudget({ usage, at }: UsageReport, limits: DatabaseLimits, now: number): NeonBudget {
  const used = {
    compute: usage.computeSeconds / NEON_FREE.computeSeconds,
    transfer: usage.transferBytes / NEON_FREE.transferBytes,
    storage: usage.storageBytes / NEON_FREE.storageBytes,
  };
  const start = Date.parse(usage.periodStart);
  const end = Date.parse(usage.periodEnd);
  const length = Math.max(end - start, DAY_MS);
  const elapsed = Math.min(Math.max(at - start, DAY_MS), length) / length;

  const levelOf = (key: "compute" | "transfer"): NeonLevel => {
    const limit = limits[key];
    if (!limit.enabled) return "normal";
    if (used[key] * 100 >= limit.stopPercent) return "stop";
    const ahead = limits.pace && used[key] >= 1 / 3 && used[key] / elapsed > 1;
    return used[key] * 100 >= limit.savePercent || ahead ? "save" : "normal";
  };
  const levels = [levelOf("compute"), levelOf("transfer")];

  let level: NeonLevel = "normal";
  // A new period starts from zero.
  if (now < end) {
    if (levels.includes("stop")) level = "stop";
    else if (levels.includes("save") && now - at < REPORT_VALID_MS) level = "save";
  }
  const hold = now < end && (["compute", "transfer"] as const).some((key) => limits[key].enabled && used[key] >= HOLD_AT);
  return { level, used, storageFull: limits.storage.enabled && used.storage * 100 >= limits.storage.warnPercent, hold };
}
