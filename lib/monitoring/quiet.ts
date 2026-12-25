import type { RunnableMonitor } from "@/lib/data/monitoring";

import { CONCURRENCY, mapLimit, safeCheck, sendAlerts, type Alert, type RunSummary } from "./run";
import { nextState, type MonitorState } from "./state";
import { clip, type CheckResult } from "./types";

// The scheduled monitors pass while the Neon free plan runs low. Every pass
// wakes the database for five minutes (about 0.02 CU-hours), and 48 passes a
// day cost more than the plan has left. So while the jobs rest, a pass checks
// the Monitors from a sealed snapshot in Redis and uses the database only when
// it must: a Monitor changed state, the snapshot is missing or old, or a post
// is due. That is a full pass about every two hours: 12 wakes a day, not 48.
// On hold (95%) the database is used once a day and for a due post; alerts go out from the snapshot.
//
// Redis commands of one quiet pass: 8. Two reads for the usage report and the
// limits (lib/neon/rest.ts), one read and one write for the snapshot, one
// write for the job's last run (lib/cron/route.ts), one read and two writes
// for the site's domain (lib/site-url.ts). No lock: two quiet passes at once
// write the same snapshot. 48 passes a day are about 11,500 commands a month
// of the 500,000 that Upstash gives free.
//
// Pure: Redis, the checks, email and the database path come in through PassDeps.

/**
 * A full pass is due when the snapshot is older than this. The schedule is 30
 * minutes, so the passes at 30, 60 and 90 minutes are quiet and the one at 120 is full.
 */
export const SNAPSHOT_MAX_AGE_MS = 110 * 60_000;
/** On hold the monitors use the database this often. */
export const HOLD_MAX_AGE_MS = 24 * 60 * 60_000;

export interface Snapshot {
  /** When a full pass wrote it. A quiet pass does not move it. */
  at: number;
  checkedAt: number;
  /** When the next scheduled post is due, so a quiet pass knows without a query. */
  nextPostAt: number | null;
  /** Who gets an alert, for a pass that cannot ask the database. */
  recipients: string[];
  /** Every enabled Monitor with its last known state. */
  monitors: RunnableMonitor[];
}

/** What the passes without the database hand to the full pass that follows them. */
export interface Carried {
  /** The Checks it already ran, so the full pass does not run them again. Empty when it ran none. */
  results: ReadonlyMap<string, CheckResult>;
  /** The state each Monitor had before those Checks. */
  states: ReadonlyMap<string, MonitorState>;
}

export interface PassDeps<T> {
  now(): number;
  /** The scheduled jobs save the database (lib/neon/rest.ts, area "jobs"). */
  resting(): Promise<boolean>;
  onHold(): Promise<boolean>;
  read(): Promise<Snapshot | null>;
  write(snapshot: Snapshot): Promise<void>;
  check(monitor: RunnableMonitor): Promise<CheckResult>;
  /** The pass that uses the database. It also rewrites the snapshot. */
  full(carried?: Carried): Promise<T>;
  /** True for the one run that may mail a change on hold, where no database write decides it. */
  claim(key: string): Promise<boolean>;
  notify(alert: Alert, recipients: string[]): Promise<void>;
  onError?: (error: unknown) => void;
  alertBudgetMs?: number;
}

export type PassOutcome<T> = { quiet: false; result: T } | { quiet: true; result: RunSummary };

export async function monitorsPass<T>(deps: PassDeps<T>): Promise<PassOutcome<T>> {
  const full = async (carried?: Carried): Promise<PassOutcome<T>> => ({ quiet: false, result: await deps.full(carried) });
  const hold = await deps.onHold();
  const resting = hold || (await deps.resting());
  const now = deps.now();
  // Redis missing or failing reads as no snapshot: the database is the fallback of the fallback.
  const saved = await deps.read().catch(() => null);
  const states = new Map((saved?.monitors ?? []).map(({ id, status, consecutiveFailures }) => [id, { status, consecutiveFailures }]));
  // What quiet passes counted, and what a hold mailed, is not in the database yet: the full pass starts from it.
  // Read at the normal level too, because a hold ends there (a new period, or the limit switched off).
  // Only while it is recent: a snapshot that Redis stopped taking writes for must not decide alerts for long.
  const behind =
    saved && saved.checkedAt > saved.at && now - saved.checkedAt <= SNAPSHOT_MAX_AGE_MS ? { results: new Map<string, CheckResult>(), states } : undefined;
  if (!resting) return full(behind);

  // On hold the database is used once a day, and at once for a post that is due.
  if (!saved || now - saved.at > (hold ? HOLD_MAX_AGE_MS : SNAPSHOT_MAX_AGE_MS) || (saved.nextPostAt !== null && saved.nextPostAt <= now)) return full(behind);

  const snapshot = saved;
  const results = new Map<string, CheckResult>();
  const checked = await mapLimit(snapshot.monitors, CONCURRENCY, async (monitor) => {
    const result = await safeCheck(() => deps.check(monitor));
    results.set(monitor.id, result);
    return { monitor, result, next: nextState(monitor, result) };
  });
  const changed = checked.filter(({ next }) => next.transition);

  if (changed.length > 0 && !hold) {
    // The database records the change and the full pass mails it, under its lock, exactly as a normal pass does.
    return full({ results, states });
  }

  // Failure counts move on here, so the second failure in a row is seen as "down" without the database.
  await deps
    .write({
      ...snapshot,
      checkedAt: now,
      monitors: checked.map(({ monitor, next }) => ({ ...monitor, status: next.status, consecutiveFailures: next.consecutiveFailures, lastCheckedAt: new Date(now) })),
    })
    .catch((error: unknown) => deps.onError?.(error));

  // Only on hold: the snapshot is then the one record of the change, and the claim keeps a second run from mailing it too.
  const alerts: Alert[] = [];
  for (const { monitor, result, next } of changed) {
    if (!next.transition || !(await deps.claim(`${monitor.id}:${next.transition}`).catch(() => true))) continue;
    alerts.push({ transition: next.transition, productName: monitor.productName, monitorName: monitor.name, message: clip(result.message) });
  }
  await sendAlerts(alerts, (alert) => deps.notify(alert, snapshot.recipients), deps.alertBudgetMs, deps.onError);

  return {
    quiet: true,
    result: {
      checked: checked.length,
      down: alerts.filter((alert) => alert.transition === "down").length,
      recovered: alerts.filter((alert) => alert.transition === "recovered").length,
    },
  };
}
