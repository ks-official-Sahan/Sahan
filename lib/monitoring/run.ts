import type { MonitorRepo, NewCheck, RunnableMonitor } from "@/lib/data/monitoring";

import { parseMonitorConfig } from "./config";
import { runDnsCheck, runGithubActionsCheck, runHttpCheck, runTcpCheck, runVercelCheck } from "./runners";
import { nextState, type MonitorState, type Transition } from "./state";
import { clip, MAX_ENABLED_MONITORS, type CheckResult } from "./types";

// One monitoring pass: run the enabled Monitors (at most CONCURRENCY at a time),
// record one Check each, apply the state machine, and report transitions.
// Pure orchestration: the database, Redis, email and secrets come in through
// RunDeps (defaults in lib/monitoring/deps.ts), so tests run without them.

export const CONCURRENCY = 16;

/**
 * May one more Monitor be enabled? `enabledCount` is the count before the change.
 * Only a Monitor that goes from disabled to enabled needs a free slot.
 */
export function canEnableMonitor(state: { enabledCount: number; wasEnabled: boolean; willBeEnabled: boolean }): boolean {
  if (!state.willBeEnabled || state.wasEnabled) return true;
  return state.enabledCount < MAX_ENABLED_MONITORS;
}

/**
 * Time all alert emails of one pass share. 80 Monitors at 16 at a time, up to 10 s each,
 * can take 50 s of the 60 s route, so the emails get what is left with a margin.
 */
export const ALERT_BUDGET_MS = 8_000;
/** Alert emails in flight at once: a burst of 80 would run into the email provider's rate limit. */
const ALERT_CONCURRENCY = 4;

export interface RunScope {
  monitorId?: string;
  productId?: string;
}

export interface Secrets {
  vercelToken?: string;
  githubToken?: string;
}

export interface Alert {
  transition: Exclude<Transition, null>;
  productName: string;
  monitorName: string;
  message: string;
}

type StateRepo = Pick<MonitorRepo, "setState" | "openIncident" | "closeIncident">;
/** Inside the transaction. `record` is set only for a manual run, so its audit row commits with the state. */
export type MonitorTx = StateRepo & { record?: (monitor: RunnableMonitor, result: CheckResult) => Promise<void> };

export interface RunDeps {
  repo: Pick<MonitorRepo, "listRunnable" | "createChecks"> & StateRepo;
  /** Runs `fn` in one transaction, so the state write and its Incident commit together. */
  transact: <T>(fn: (tx: MonitorTx) => Promise<T>) => Promise<T>;
  /** A manual run: every Check gets an audit row, so every state write needs the transaction. */
  audited?: boolean;
  secrets: Secrets;
  runCheck?: (monitor: RunnableMonitor, secrets: Secrets) => Promise<CheckResult>;
  /** Called after commit, once per transition. Must not throw; errors are swallowed by runMonitors. */
  notify: (alert: Alert) => Promise<void>;
  now: () => Date;
  onError?: (error: unknown) => void;
  /** How long the pass waits for all its alert emails. Tests pass a short one. */
  alertBudgetMs?: number;
  /**
   * The state the passes without the database (./quiet.ts) held for a Monitor. An alert is decided
   * from it, since they counted failures the database has not seen; the write still starts from the stored row.
   */
  carried?: ReadonlyMap<string, MonitorState>;
  /** Gets every Monitor with the state this pass left it in, once the Checks are written. Must not throw. */
  keep?: (monitors: RunnableMonitor[]) => Promise<void>;
}

export interface RunSummary {
  checked: number;
  down: number;
  recovered: number;
}

/** Dispatches one Monitor to its runner. Never throws. */
export async function dispatchCheck(monitor: Pick<RunnableMonitor, "kind" | "config">, secrets: Secrets): Promise<CheckResult> {
  const parsed = parseMonitorConfig(monitor.kind, monitor.config);
  if (!parsed.ok) return { ok: false, latencyMs: 0, message: clip(`invalid config: ${parsed.error}`) };
  switch (monitor.kind) {
    case "HTTP":
      return runHttpCheck(parsed.config as Parameters<typeof runHttpCheck>[0]);
    case "TCP":
      return runTcpCheck(parsed.config as Parameters<typeof runTcpCheck>[0]);
    case "DNS":
      return runDnsCheck(parsed.config as Parameters<typeof runDnsCheck>[0]);
    case "VERCEL":
      return runVercelCheck(parsed.config as Parameters<typeof runVercelCheck>[0], secrets.vercelToken);
    case "GITHUB_ACTIONS":
      return runGithubActionsCheck(parsed.config as Parameters<typeof runGithubActionsCheck>[0], secrets.githubToken);
  }
}

/** Runs `tasks` with at most `limit` in flight. Results keep the input order. */
export async function mapLimit<T, R>(items: readonly T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await task(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/** Resolves when `send` settles or when the budget runs out, whichever is first. The timer is cleared either way. */
function withinBudget(send: Promise<void>, budgetMs: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`alert email took longer than ${budgetMs} ms`)), budgetMs);
  });
  return Promise.race([send, late]).finally(() => clearTimeout(timer));
}

/** One Check that cannot throw: runners never do, but a broken one must not stop the pass. */
export async function safeCheck(run: () => Promise<CheckResult>): Promise<CheckResult> {
  try {
    return await run();
  } catch (error) {
    return { ok: false, latencyMs: 0, message: clip(error instanceof Error ? error.message : "check failed") };
  }
}

/**
 * Email is best effort: a failed or slow send never fails the run or rolls back the state.
 * A few at a time against one shared deadline; the async wrapper turns a synchronous throw into a rejection.
 */
export async function sendAlerts(alerts: readonly Alert[], notify: (alert: Alert) => Promise<void>, budgetMs = ALERT_BUDGET_MS, onError?: (error: unknown) => void): Promise<void> {
  const deadline = Date.now() + budgetMs;
  await mapLimit(alerts, ALERT_CONCURRENCY, (alert) =>
    withinBudget((async () => notify(alert))(), Math.max(0, deadline - Date.now())).catch((error: unknown) => onError?.(error))
  );
}

export async function runMonitors(scope: RunScope, deps: RunDeps): Promise<RunSummary> {
  const monitors = await deps.repo.listRunnable(scope);
  const runCheck = deps.runCheck ?? dispatchCheck;
  const summary: RunSummary = { checked: 0, down: 0, recovered: 0 };
  const checks: NewCheck[] = [];

  const kept: RunnableMonitor[] = [];

  const transitions = await mapLimit(monitors, CONCURRENCY, async (monitor) => {
    const at = deps.now();
    const result = await safeCheck(() => runCheck(monitor, deps.secrets));
    const message = clip(result.message);
    checks.push({ monitorId: monitor.id, at, ok: result.ok, latencyMs: result.latencyMs, message });

    const stored: MonitorState = { status: monitor.status, consecutiveFailures: monitor.consecutiveFailures };
    const next = nextState(deps.carried?.get(monitor.id) ?? stored, result);
    kept.push({ ...monitor, status: next.status, consecutiveFailures: next.consecutiveFailures, lastCheckedAt: at });
    // The Incident follows the stored row. Without a carried state these are the two transitions.
    const opens = next.status === "DOWN" && stored.status !== "DOWN";
    const closes = next.status !== "DOWN" && stored.status === "DOWN";
    // Compare-and-set on the state this run read: an overlapping run that already
    // moved the Monitor makes this write a no-op, so no Incident or email is duplicated.
    const write = (repo: StateRepo) =>
      repo.setState(
        monitor.id,
        stored,
        { status: next.status, consecutiveFailures: next.consecutiveFailures, lastCheckedAt: at }
      );
    // Most passes change nothing but the time: one statement needs no transaction.
    if (!opens && !closes && !next.transition && !deps.audited) {
      await write(deps.repo);
      return null;
    }
    const applied = await deps.transact(async (tx) => {
      await tx.record?.(monitor, result);
      const written = await write(tx);
      if (written && opens) await tx.openIncident(monitor.id, at, message);
      if (written && closes) await tx.closeIncident(monitor.id, at, message);
      return written;
    });
    if (!applied || !next.transition) return null;
    return { transition: next.transition, productName: monitor.productName, monitorName: monitor.name, message } satisfies Alert;
  });

  await deps.repo.createChecks(checks);
  summary.checked = monitors.length;
  await deps.keep?.(kept);

  const alerts: Alert[] = [];
  for (const alert of transitions) {
    if (!alert) continue;
    if (alert.transition === "down") summary.down++;
    else summary.recovered++;
    alerts.push(alert);
  }

  await sendAlerts(alerts, deps.notify, deps.alertBudgetMs, deps.onError);
  return summary;
}
