import type { AiIncidentRepo, OpenIncident, OutcomeSource } from "@/lib/data/ai-incidents";
import type { HealthRow, HealthStateRepo } from "@/lib/data/health-state";
import { nextHealth, type Outcome } from "@sahan-sac/ai-core/incidents";

import type { HealthTx, Transact } from "./record";

// In-memory stand-ins for the health repositories, for the tests in this folder.
// `transact` runs one transaction at a time, which is what the row lock does in
// production: a second transaction on the same rows waits for the first.

export function serialTransact(tx: HealthTx): Transact {
  let chain: Promise<unknown> = Promise.resolve();
  return <T>(fn: (t: HealthTx) => Promise<T>) => {
    const run = chain.then(() => fn(tx));
    chain = run.catch(() => undefined);
    return run;
  };
}

export function fakeIncidents() {
  const states = new Map<string, { failures: number; open: boolean }>();
  const incidents: Array<OpenIncident & { endedAt: Date | null }> = [];
  const repo: AiIncidentRepo = {
    async recordOutcome(providerId: string, outcome: Outcome, at: Date, _source: OutcomeSource) {
      const prev = states.get(providerId) ?? { failures: 0, open: false };
      // A gap between read and write: without the transaction lock, two outcomes would both see `prev`.
      await new Promise((resolve) => setImmediate(resolve));
      const step = nextHealth(prev, outcome);
      states.set(providerId, { failures: step.failures, open: step.open });
      if (step.transition === "opened") incidents.push({ providerId, startedAt: at, lastError: outcome.ok ? null : outcome.errorClass, endedAt: null });
      if (step.transition === "closed") for (const i of incidents) if (i.providerId === providerId && i.endedAt === null) i.endedAt = at;
      return step.transition;
    },
    async open() {
      return incidents.filter((i) => i.endedAt === null).map(({ providerId, startedAt, lastError }) => ({ providerId, startedAt, lastError }));
    },
    async pruneClosedBefore(before: Date) {
      const due = incidents.filter((i) => i.endedAt !== null && i.endedAt < before);
      for (const i of due) incidents.splice(incidents.indexOf(i), 1);
      return due.length;
    },
  };
  return { repo, states, incidents };
}

/** Test-only: the in-memory health repositories. Production code never imports this file. */
export function fakeHealthState() {
  const rows = new Map<string, HealthRow & { lastError: string | null; checkedAt: Date }>();
  const claims = new Set<string>();
  const clock = new Map<string, Date>();
  const repo: HealthStateRepo = {
    async step(key, at, decide) {
      const prev = rows.get(key) ?? { consecutiveFailures: 0, alertState: null };
      const { next, result } = decide(prev);
      rows.set(key, { ...next, checkedAt: at });
      return result;
    },
    async claim(key) {
      if (claims.has(key)) return false;
      claims.add(key);
      return true;
    },
    async release(key) {
      claims.delete(key);
    },
    async restore(key, from, to) {
      const row = rows.get(key);
      if (row && row.alertState === from) rows.set(key, { ...row, alertState: to });
    },
    async pruneLimitAlertsBefore() {
      return 0;
    },
    async integrationResults() {
      return [...rows].filter(([key]) => key.startsWith("integration:")).map(([key, row]) => ({ name: key.slice(12), failures: row.consecutiveFailures, checkedAt: row.checkedAt }));
    },
    async lastError(key) {
      return rows.get(key)?.lastError ?? null;
    },
    async claimClock(key, at, everyMs) {
      const last = clock.get(key);
      if (last && at.getTime() - last.getTime() < everyMs) return false;
      clock.set(key, at);
      return true;
    },
  };
  return { repo, rows, claims, clock };
}
