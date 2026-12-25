import { test, describe } from "node:test";
import { strict as assert } from "node:assert";

import type { MonitorRepo, NewCheck, RunnableMonitor } from "@/lib/data/monitoring";

import { canEnableMonitor, CONCURRENCY, runMonitors, type Alert, type RunDeps } from "./run";
import { nextState } from "./state";
import type { CheckResult } from "./types";

const NOW = new Date("2026-12-13T10:00:00Z");

function monitor(overrides: Partial<RunnableMonitor> = {}): RunnableMonitor {
  return {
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
  };
}

/** In-memory stand-in for the repo: a Monitor's stored state is what setState compares against. */
function fakeRepo(monitors: RunnableMonitor[]) {
  const stored = new Map(monitors.map((m) => [m.id, { status: m.status, consecutiveFailures: m.consecutiveFailures }]));
  const incidents: Array<{ monitorId: string; kind: "open" | "close"; message: string }> = [];
  const checks: NewCheck[] = [];
  const repo = {
    async listRunnable() {
      return monitors;
    },
    async createChecks(rows: NewCheck[]) {
      checks.push(...rows);
    },
    async setState(id: string, expected: { status: string; consecutiveFailures: number }, next: { status: string; consecutiveFailures: number }) {
      const current = stored.get(id);
      if (!current || current.status !== expected.status || current.consecutiveFailures !== expected.consecutiveFailures) return false;
      stored.set(id, { status: next.status as typeof current.status, consecutiveFailures: next.consecutiveFailures });
      return true;
    },
    async openIncident(monitorId: string, _at: Date, message: string) {
      incidents.push({ monitorId, kind: "open", message });
    },
    async closeIncident(monitorId: string, _at: Date, message: string) {
      incidents.push({ monitorId, kind: "close", message });
    },
  } as unknown as Pick<MonitorRepo, "listRunnable" | "createChecks"> & Pick<MonitorRepo, "setState" | "openIncident" | "closeIncident">;
  return { repo, stored, incidents, checks };
}

function deps(repo: ReturnType<typeof fakeRepo>["repo"], results: Record<string, CheckResult>, alerts: Alert[]): RunDeps {
  return {
    repo,
    transact: (fn) => fn(repo),
    secrets: {},
    runCheck: async (m) => results[m.id] ?? { ok: true, latencyMs: 5, message: "ok" },
    notify: async (alert) => {
      alerts.push(alert);
    },
    now: () => NOW,
  };
}

const pass: CheckResult = { ok: true, latencyMs: 5, message: "HTTP 200" };
const fail: CheckResult = { ok: false, latencyMs: 0, message: "HTTP 500" };

describe("nextState", () => {
  test("one failure keeps an UP Monitor UP and sends nothing", () => {
    const next = nextState({ status: "UP", consecutiveFailures: 0 }, fail);
    assert.deepEqual(next, { status: "UP", consecutiveFailures: 1, transition: null });
  });

  test("the second consecutive failure goes DOWN and reports a transition", () => {
    const next = nextState({ status: "UP", consecutiveFailures: 1 }, fail);
    assert.deepEqual(next, { status: "DOWN", consecutiveFailures: 2, transition: "down" });
  });

  test("a pass from DOWN recovers; a pass from UNKNOWN is silent", () => {
    assert.equal(nextState({ status: "DOWN", consecutiveFailures: 5 }, pass).transition, "recovered");
    assert.deepEqual(nextState({ status: "UNKNOWN", consecutiveFailures: 0 }, pass), {
      status: "UP",
      consecutiveFailures: 0,
      transition: null,
    });
  });

  test("a pending result changes nothing", () => {
    const next = nextState({ status: "DOWN", consecutiveFailures: 2 }, { ok: true, pending: true });
    assert.deepEqual(next, { status: "DOWN", consecutiveFailures: 2, transition: null });
  });
});

describe("runMonitors state machine", () => {
  test("fail, fail opens an Incident and emails once; pass closes it and emails once", async () => {
    const m = monitor();
    const { repo, stored, incidents, checks } = fakeRepo([m]);
    const alerts: Alert[] = [];
    const results: Record<string, CheckResult> = { m1: fail };
    const d = deps(repo, results, alerts);

    await runMonitors({}, d);
    assert.equal(stored.get("m1")?.status, "UP");
    assert.equal(alerts.length, 0);
    assert.equal(incidents.length, 0);

    // The second run reads the state the first run wrote.
    const m2 = monitor({ status: "UP", consecutiveFailures: 1 });
    const ctx2 = fakeRepo([m2]);
    const alerts2: Alert[] = [];
    await runMonitors({}, deps(ctx2.repo, results, alerts2));
    assert.equal(ctx2.stored.get("m1")?.status, "DOWN");
    assert.deepEqual(ctx2.incidents, [{ monitorId: "m1", kind: "open", message: "HTTP 500" }]);
    assert.equal(alerts2.length, 1);
    assert.equal(alerts2[0].transition, "down");
    assert.equal(alerts2[0].productName, "Site");

    // Pass from DOWN: closes the Incident and emails recovery.
    const m3 = monitor({ status: "DOWN", consecutiveFailures: 2 });
    const ctx3 = fakeRepo([m3]);
    const alerts3: Alert[] = [];
    await runMonitors({}, deps(ctx3.repo, { m1: pass }, alerts3));
    assert.equal(ctx3.stored.get("m1")?.status, "UP");
    assert.deepEqual(ctx3.incidents.map((i) => i.kind), ["close"]);
    assert.equal(alerts3.length, 1);
    assert.equal(alerts3[0].transition, "recovered");
    assert.equal(checks.length, 1);
  });

  test("a DOWN Monitor that keeps failing sends no further email", async () => {
    const m = monitor({ status: "DOWN", consecutiveFailures: 3 });
    const { repo, incidents } = fakeRepo([m]);
    const alerts: Alert[] = [];
    await runMonitors({}, deps(repo, { m1: fail }, alerts));
    assert.equal(alerts.length, 0);
    assert.equal(incidents.length, 0);
  });

  test("a lost compare-and-set (another run moved the state) opens nothing and emails nothing", async () => {
    const m = monitor({ status: "UP", consecutiveFailures: 1 });
    const ctx = fakeRepo([m]);
    // Another run already moved the stored state after this run read it.
    ctx.stored.set("m1", { status: "DOWN", consecutiveFailures: 2 });
    const alerts: Alert[] = [];
    await runMonitors({}, deps(ctx.repo, { m1: fail }, alerts));
    assert.equal(alerts.length, 0);
    assert.equal(ctx.incidents.length, 0);
  });

  test("a transaction runs only for a transition or a manual run", async () => {
    const run = async (result: CheckResult, audited: boolean) => {
      const { repo, stored } = fakeRepo([monitor({ id: "m1", status: "UP", consecutiveFailures: 1 })]);
      let transactions = 0;
      await runMonitors(
        {},
        {
          ...deps(repo, { m1: result }, []),
          audited,
          transact: (fn) => {
            transactions += 1;
            return fn(repo);
          },
        }
      );
      return { transactions, state: stored.get("m1") };
    };
    assert.deepEqual(await run(pass, false), { transactions: 0, state: { status: "UP", consecutiveFailures: 0 } });
    assert.equal((await run(pass, true)).transactions, 1);
    assert.deepEqual(await run(fail, false), { transactions: 1, state: { status: "DOWN", consecutiveFailures: 2 } });
  });

  test("a runner that throws is recorded as a failed Check and the pass continues", async () => {
    const m = monitor();
    const ctx = fakeRepo([m]);
    const d = deps(ctx.repo, {}, []);
    d.runCheck = async () => {
      throw new Error("boom");
    };
    const summary = await runMonitors({}, d);
    assert.equal(summary.checked, 1);
    assert.equal(ctx.checks[0].ok, false);
    assert.equal(ctx.checks[0].message, "boom");
  });

  test("never runs more than CONCURRENCY checks at once", async () => {
    const monitors = Array.from({ length: 25 }, (_, i) => monitor({ id: `m${i}` }));
    const ctx = fakeRepo(monitors);
    let inFlight = 0;
    let peak = 0;
    const d = deps(ctx.repo, {}, []);
    d.runCheck = async () => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight--;
      return pass;
    };
    await runMonitors({}, d);
    assert.equal(ctx.checks.length, 25);
    assert.equal(peak, CONCURRENCY);
  });
});

describe("runMonitors alert emails", () => {
  const down: CheckResult = { ok: false, latencyMs: 5, message: "HTTP 500" };
  // Both Monitors start UP with one failure already, so this pass's failure is the second and sends "down".
  const twoDown = () => fakeRepo([monitor({ id: "m1", name: "A", status: "UP", consecutiveFailures: 1 }), monitor({ id: "m2", name: "B", status: "UP", consecutiveFailures: 1 })]);

  test("alerts of one pass are sent at the same time", async () => {
    const ctx = twoDown();
    let inFlight = 0;
    let peak = 0;
    const d = deps(ctx.repo, { m1: down, m2: down }, []);
    d.notify = async () => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight--;
    };
    const summary = await runMonitors({}, d);
    assert.equal(summary.down, 2);
    assert.equal(peak, 2);
  });

  test("a send that never resolves does not hold up the other, and the pass returns within the budget", async () => {
    const ctx = twoDown();
    const delivered: string[] = [];
    const errors: unknown[] = [];
    const d = deps(ctx.repo, { m1: down, m2: down }, []);
    d.alertBudgetMs = 20;
    d.onError = (error) => errors.push(error);
    d.notify = async (alert) => {
      if (alert.monitorName === "A") return new Promise<void>(() => {});
      delivered.push(alert.monitorName);
    };
    const started = Date.now();
    await runMonitors({}, d);
    assert.ok(Date.now() - started < 1000, "pass waited past the budget");
    assert.deepEqual(delivered, ["B"]);
    assert.equal(errors.length, 1);
    // The message names what was left of the shared budget, which is under 20 ms once the pass has spent any.
    assert.match(String((errors[0] as Error).message), /longer than \d+ ms/);
  });

  test("a failing send is reported through onError and the other still goes out", async () => {
    const ctx = twoDown();
    const delivered: string[] = [];
    const errors: unknown[] = [];
    const d = deps(ctx.repo, { m1: down, m2: down }, []);
    d.onError = (error) => errors.push(error);
    d.notify = async (alert) => {
      if (alert.monitorName === "A") throw new Error("resend down");
      delivered.push(alert.monitorName);
    };
    await runMonitors({}, d);
    assert.deepEqual(delivered, ["B"]);
    assert.deepEqual(errors.map((e) => (e as Error).message), ["resend down"]);
  });
});

describe("canEnableMonitor", () => {
  test("39 enabled, enabling one: ok (the 40th slot)", () => {
    assert.equal(canEnableMonitor({ enabledCount: 39, wasEnabled: false, willBeEnabled: true }), true);
  });

  test("80 enabled, enabling one: refused", () => {
    assert.equal(canEnableMonitor({ enabledCount: 80, wasEnabled: false, willBeEnabled: true }), false);
  });

  test("80 enabled, editing an already-enabled one: ok", () => {
    assert.equal(canEnableMonitor({ enabledCount: 80, wasEnabled: true, willBeEnabled: true }), true);
  });

  test("80 enabled, creating one disabled: ok", () => {
    assert.equal(canEnableMonitor({ enabledCount: 80, wasEnabled: false, willBeEnabled: false }), true);
  });

  test("80 enabled, disabling an enabled one: ok", () => {
    assert.equal(canEnableMonitor({ enabledCount: 80, wasEnabled: true, willBeEnabled: false }), true);
  });
});
