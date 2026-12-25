import assert from "node:assert/strict";
import { test } from "node:test";

import type { MonitorRepo, RunnableMonitor } from "@/lib/data/monitoring";

import { monitorsPass, SNAPSHOT_MAX_AGE_MS, type Carried, type PassDeps, type Snapshot } from "./quiet";
import { runMonitors, type Alert, type RunSummary } from "./run";
import type { CheckResult } from "./types";

const NOW = Date.parse("2026-12-25T12:00:00Z");
const MINUTE = 60_000;
const pass: CheckResult = { ok: true, latencyMs: 5, message: "HTTP 200" };
const fail: CheckResult = { ok: false, latencyMs: 0, message: "HTTP 500" };

const monitor = (overrides: Partial<RunnableMonitor> = {}): RunnableMonitor => ({
  id: "m1",
  productId: "p1",
  kind: "HTTP",
  name: "Home",
  enabled: true,
  config: { url: "https://example.com" },
  status: "UP",
  consecutiveFailures: 0,
  lastCheckedAt: null,
  productName: "Site",
  productSlug: "site",
  ...overrides,
});

/** A database that counts every call, a snapshot in memory, and the real full pass (runMonitors) on top of them. */
function world(options: { level?: "normal" | "rest" | "hold"; snapshot?: Partial<Snapshot> | null; stored?: RunnableMonitor[]; result?: CheckResult } = {}) {
  const stored = options.stored ?? [monitor()];
  let dbCalls = 0;
  const incidents: string[] = [];
  const alerts: Array<{ alert: Alert; to: string[] }> = [];
  const writes: Snapshot[] = [];
  let checks = 0;
  let snapshot: Snapshot | null =
    options.snapshot === null ? null : { at: NOW - 30 * MINUTE, checkedAt: NOW - 30 * MINUTE, nextPostAt: null, recipients: ["dev@example.com"], monitors: stored.map((m) => ({ ...m })), ...options.snapshot };
  const repo = {
    listRunnable: async () => (dbCalls++, stored),
    createChecks: async () => void dbCalls++,
    async setState(id: string, expected: { status: string; consecutiveFailures: number }, next: { status: RunnableMonitor["status"]; consecutiveFailures: number }) {
      dbCalls++;
      const row = stored.find((m) => m.id === id);
      if (!row || row.status !== expected.status || row.consecutiveFailures !== expected.consecutiveFailures) return false;
      Object.assign(row, { status: next.status, consecutiveFailures: next.consecutiveFailures });
      return true;
    },
    openIncident: async (id: string) => void incidents.push(`open ${id}`),
    closeIncident: async (id: string) => void incidents.push(`close ${id}`),
  } as unknown as Pick<MonitorRepo, "listRunnable" | "createChecks" | "setState" | "openIncident" | "closeIncident">;
  const check = async () => (checks++, options.result ?? pass);
  const fulls: Array<Carried | undefined> = [];
  const deps: PassDeps<RunSummary> = {
    now: () => NOW,
    resting: async () => options.level !== "normal",
    onHold: async () => options.level === "hold",
    read: async () => snapshot,
    write: async (next) => void (writes.push(next), (snapshot = next)),
    check,
    full: (carried) => {
      fulls.push(carried);
      return runMonitors({}, {
        repo,
        transact: (fn) => fn(repo),
        secrets: {},
        runCheck: async (m) => carried?.results.get(m.id) ?? check(),
        carried: carried?.states,
        keep: async (monitors) => void (snapshot = { at: NOW, checkedAt: NOW, nextPostAt: null, recipients: ["dev@example.com"], monitors }),
        notify: async (alert) => void alerts.push({ alert, to: ["db"] }),
        now: () => new Date(NOW),
      });
    },
    claim: async () => true,
    notify: async (alert, to) => void alerts.push({ alert, to }),
  };
  return { deps, stored, incidents, alerts, writes, fulls, dbCalls: () => dbCalls, checks: () => checks, snapshot: () => snapshot };
}

test("at the normal level every pass is the full one", async () => {
  const w = world({ level: "normal" });
  assert.equal((await monitorsPass(w.deps)).quiet, false);
  assert.ok(w.dbCalls() > 0);
  assert.deepEqual(w.fulls, [undefined]);
});

test("a hold that ends at the normal level mails nothing twice", async () => {
  // The hold mailed "down" and the Monitor still fails: the database catches up, silently.
  const held = { at: 0, checkedAt: NOW - 30 * MINUTE, monitors: [monitor({ status: "DOWN" as const, consecutiveFailures: 4 })] };
  const down = world({ level: "normal", snapshot: held, result: fail });
  await monitorsPass(down.deps);
  await monitorsPass(down.deps);
  assert.deepEqual([down.stored[0].status, down.incidents, down.alerts], ["DOWN", ["open m1"], []]);

  // It came back: one "recovered" for the one "down".
  const up = world({ level: "normal", snapshot: held });
  await monitorsPass(up.deps);
  await monitorsPass(up.deps);
  assert.deepEqual(up.alerts.map(({ alert }) => alert.transition), ["recovered"]);

  // A snapshot nobody has written for hours says nothing: the database decides.
  const stale = world({ level: "normal", snapshot: { ...held, checkedAt: NOW - 3 * 60 * MINUTE } });
  await monitorsPass(stale.deps);
  assert.deepEqual([stale.fulls, stale.alerts], [[undefined], []]);
});

test("a quiet pass with nothing changed checks the Monitors and never calls the database", async () => {
  const w = world();
  const outcome = await monitorsPass(w.deps);
  assert.deepEqual(outcome, { quiet: true, result: { checked: 1, down: 0, recovered: 0 } });
  assert.equal(w.dbCalls(), 0);
  assert.equal(w.checks(), 1);
  // One write: the time of the check moves, the time of the last full pass does not.
  assert.equal(w.writes.length, 1);
  assert.deepEqual([w.writes[0].checkedAt, w.writes[0].at], [NOW, NOW - 30 * MINUTE]);
  assert.deepEqual(w.alerts, []);
});

test("one failure stays quiet; the second is a change: a full pass, one Incident and one alert, with no second round of checks", async () => {
  const w = world({ result: fail });
  assert.equal((await monitorsPass(w.deps)).quiet, true);
  assert.equal(w.dbCalls(), 0);
  assert.equal(w.snapshot()?.monitors[0].consecutiveFailures, 1);

  const outcome = await monitorsPass(w.deps);
  assert.deepEqual(outcome, { quiet: false, result: { checked: 1, down: 1, recovered: 0 } });
  assert.equal(w.checks(), 2);
  // The database had not seen the first failure: the state the quiet pass carried decides the alert.
  assert.deepEqual([w.stored[0].status, w.stored[0].consecutiveFailures], ["DOWN", 2]);
  assert.deepEqual(w.incidents, ["open m1"]);
  assert.deepEqual(w.alerts.map(({ alert, to }) => [alert.transition, to]), [["down", ["db"]]]);

  // Down and still failing: quiet again, and nobody is mailed twice.
  assert.equal((await monitorsPass(w.deps)).quiet, true);
  assert.equal(w.alerts.length, 1);
});

test("a recovery is a change too", async () => {
  const w = world({ stored: [monitor({ status: "DOWN", consecutiveFailures: 3 })] });
  assert.deepEqual(await monitorsPass(w.deps), { quiet: false, result: { checked: 1, down: 0, recovered: 1 } });
  assert.deepEqual(w.incidents, ["close m1"]);
  assert.equal(w.alerts.length, 1);
});

test("a missing snapshot, an old one and a due post each force the full pass", async () => {
  for (const snapshot of [null, { at: NOW - SNAPSHOT_MAX_AGE_MS - 1 }, { nextPostAt: NOW - 1 }]) {
    const w = world({ snapshot });
    assert.equal((await monitorsPass(w.deps)).quiet, false, JSON.stringify(snapshot));
    assert.equal(w.fulls.length, 1);
    assert.equal(w.fulls[0]?.results.size ?? 0, 0);
    assert.equal(w.snapshot()?.at, NOW);
  }
  // 90 minutes old with a post due later: still quiet.
  const w = world({ snapshot: { at: NOW - 90 * MINUTE, nextPostAt: NOW + 1 } });
  assert.equal((await monitorsPass(w.deps)).quiet, true);
});

test("on hold a snapshot up to a day old is used and a change is mailed from it, once, without the database", async () => {
  const w = world({ level: "hold", result: fail, snapshot: { at: NOW - 23 * 60 * MINUTE, monitors: [monitor({ consecutiveFailures: 1 })] } });
  assert.deepEqual(await monitorsPass(w.deps), { quiet: true, result: { checked: 1, down: 1, recovered: 0 } });
  assert.deepEqual(w.alerts.map(({ alert, to }) => [alert.transition, alert.monitorName, to]), [["down", "Home", ["dev@example.com"]]]);
  assert.equal(w.snapshot()?.monitors[0].status, "DOWN");
  await monitorsPass(w.deps);
  assert.equal(w.alerts.length, 1);
  assert.equal(w.dbCalls(), 0);
  assert.deepEqual(w.fulls, []);
});

test("on hold the database is used once a day, and at once for a post that is due", async () => {
  const old = world({ level: "hold", snapshot: { at: NOW - 25 * 60 * MINUTE } });
  assert.equal((await monitorsPass(old.deps)).quiet, false);
  const post = world({ level: "hold", snapshot: { nextPostAt: NOW - 1 } });
  assert.equal((await monitorsPass(post.deps)).quiet, false);
});

test("on hold a run that lost the claim does not mail", async () => {
  const w = world({ level: "hold", result: fail, snapshot: { monitors: [monitor({ consecutiveFailures: 1 })] } });
  w.deps.claim = async () => false;
  await monitorsPass(w.deps);
  assert.deepEqual(w.alerts, []);
});

test("on hold with no snapshot the database is read once", async () => {
  const w = world({ level: "hold", snapshot: null });
  assert.equal((await monitorsPass(w.deps)).quiet, false);
  assert.equal((await monitorsPass(w.deps)).quiet, true);
});
test("after a hold the database is brought in line without a second alert", async () => {
  // The hold mailed "down"; the database still says UP.
  const w = world({ snapshot: { at: 0, checkedAt: NOW - 30 * MINUTE, monitors: [monitor({ status: "DOWN", consecutiveFailures: 4 })] }, result: fail });
  await monitorsPass(w.deps);
  assert.deepEqual([w.stored[0].status, w.incidents, w.alerts], ["DOWN", ["open m1"], []]);
  assert.equal((await monitorsPass(w.deps)).quiet, true);
  assert.deepEqual(w.alerts, []);
});

test("a Monitor that came back by the end of a hold is mailed as recovered", async () => {
  const w = world({ snapshot: { at: 0, checkedAt: NOW - 30 * MINUTE, monitors: [monitor({ status: "DOWN", consecutiveFailures: 4 })] } });
  await monitorsPass(w.deps);
  assert.deepEqual([w.stored[0].status, w.incidents, w.alerts.map(({ alert }) => alert.transition)], ["UP", [], ["recovered"]]);
});
