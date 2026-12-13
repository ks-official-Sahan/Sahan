import type { MonitorRepo, NewCheck, RunnableMonitor } from "@/lib/data/monitoring";

import { parseMonitorConfig } from "./config";
import { runDnsCheck, runGithubActionsCheck, runHttpCheck, runTcpCheck, runVercelCheck } from "./runners";
import { nextState, type Transition } from "./state";
import { clip, type CheckResult } from "./types";

// One monitoring pass: run the enabled Monitors (at most CONCURRENCY at a time),
// record one Check each, apply the state machine, and report transitions.
// Pure orchestration: the database, Redis, email and secrets come in through
// RunDeps (defaults in lib/monitoring/deps.ts), so tests run without them.

export const CONCURRENCY = 8;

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
  secrets: Secrets;
  runCheck?: (monitor: RunnableMonitor, secrets: Secrets) => Promise<CheckResult>;
  /** Called after commit, once per transition. Must not throw; errors are swallowed by runMonitors. */
  notify: (alert: Alert) => Promise<void>;
  now: () => Date;
  onError?: (error: unknown) => void;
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
async function mapLimit<T, R>(items: readonly T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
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

export async function runMonitors(scope: RunScope, deps: RunDeps): Promise<RunSummary> {
  const monitors = await deps.repo.listRunnable(scope);
  const runCheck = deps.runCheck ?? dispatchCheck;
  const summary: RunSummary = { checked: 0, down: 0, recovered: 0 };
  const checks: NewCheck[] = [];

  const transitions = await mapLimit(monitors, CONCURRENCY, async (monitor) => {
    const at = deps.now();
    let result: CheckResult;
    try {
      result = await runCheck(monitor, deps.secrets);
    } catch (error) {
      // Runners never throw, but a broken runner must not stop the pass.
      result = { ok: false, latencyMs: 0, message: clip(error instanceof Error ? error.message : "check failed") };
    }
    const message = clip(result.message);
    checks.push({ monitorId: monitor.id, at, ok: result.ok, latencyMs: result.latencyMs, message });

    const next = nextState({ status: monitor.status, consecutiveFailures: monitor.consecutiveFailures }, result);
    // Compare-and-set on the state this run read: an overlapping run that already
    // moved the Monitor makes this write a no-op, so no Incident or email is duplicated.
    const applied = await deps.transact(async (tx) => {
      await tx.record?.(monitor, result);
      const written = await tx.setState(
        monitor.id,
        { status: monitor.status, consecutiveFailures: monitor.consecutiveFailures },
        { status: next.status, consecutiveFailures: next.consecutiveFailures, lastCheckedAt: at }
      );
      if (written && next.transition === "down") await tx.openIncident(monitor.id, at, message);
      if (written && next.transition === "recovered") await tx.closeIncident(monitor.id, at, message);
      return written;
    });
    if (!applied || !next.transition) return null;
    return { transition: next.transition, productName: monitor.productName, monitorName: monitor.name, message } satisfies Alert;
  });

  await deps.repo.createChecks(checks);
  summary.checked = monitors.length;

  for (const alert of transitions) {
    if (!alert) continue;
    if (alert.transition === "down") summary.down++;
    else summary.recovered++;
    // Email is best effort: a failed send never fails the run or rolls back the state.
    await deps.notify(alert).catch((error: unknown) => deps.onError?.(error));
  }
  return summary;
}
