import assert from "node:assert/strict";
import { test } from "node:test";

import type { Outcome } from "@sahan-sac/ai-core/incidents";

import { CHECK_EVERY_MS, runScheduledChecks, type Probe } from "./checks";
import { fakeHealthState, fakeIncidents, serialTransact } from "./test-fakes";

const at = new Date("2026-12-22T10:00:00Z");

function world(probes: Probe[] = [], providers: string[] = []) {
  const incidents = fakeIncidents();
  const health = fakeHealthState();
  const transact = serialTransact({ aiIncidents: incidents.repo, healthState: health.repo } as never);
  const calls: string[] = [];
  return {
    incidents,
    health,
    calls,
    deps: {
      now: () => at,
      transact,
      claimClock: health.repo.claimClock,
      providerIds: async () => providers,
      checkProvider: async (id: string): Promise<Outcome | null> => {
        calls.push(id);
        return id === "openai" ? { ok: false, errorClass: "http_503" } : { ok: true };
      },
      probes: [{ name: "Probes", run: async () => probes }],
      capMs: undefined as number | undefined,
    },
  };
}

test("the scheduled checks run at most once per 30 minutes, even when two runs overlap", async () => {
  const w = world([], ["groq"]);
  const [a, b] = await Promise.all([runScheduledChecks(w.deps), runScheduledChecks(w.deps)]);
  assert.equal([a.ran, b.ran].filter(Boolean).length, 1);
  assert.deepEqual(w.calls, ["groq"]);
  const later = { ...w.deps, now: () => new Date(at.getTime() + CHECK_EVERY_MS - 1) };
  assert.equal((await runScheduledChecks(later)).ran, false);
  const due = { ...w.deps, now: () => new Date(at.getTime() + CHECK_EVERY_MS) };
  assert.equal((await runScheduledChecks(due)).ran, true);
});

test("every configured provider is checked in parallel, not one after another", async () => {
  let inFlight = 0;
  let peak = 0;
  const w = world([], ["a", "b", "c"]);
  w.deps.checkProvider = async (): Promise<Outcome | null> => {
    inFlight++;
    peak = Math.max(peak, inFlight);
    await new Promise((resolve) => setTimeout(resolve, 5));
    inFlight--;
    return { ok: true };
  };
  await runScheduledChecks(w.deps);
  assert.equal(peak, 3);
});

test("a provider check that throws says nothing about the provider", async () => {
  const w = world([], ["groq"]);
  w.deps.checkProvider = async (): Promise<Outcome | null> => {
    throw new Error("boom");
  };
  const result = await runScheduledChecks(w.deps);
  assert.equal(result.ran, true);
  assert.equal(w.incidents.states.get("groq"), undefined);
});

test("a failing provider check counts toward an incident; a not-checked one does not", async () => {
  const w = world([], ["openai", "nvidia"]);
  w.deps.checkProvider = async (id: string): Promise<Outcome | null> => (id === "openai" ? { ok: false, errorClass: "http_503" } : null);
  await runScheduledChecks(w.deps);
  assert.equal(w.incidents.states.get("openai")?.failures, 1);
  assert.equal(w.incidents.states.get("nvidia"), undefined);
});

test("integration checks: three failures in a row open it once, the next success closes it, a missing ping is skipped", async () => {
  const transitions: string[] = [];
  const w = world([{ name: "Redis", reachable: false }, { name: "Database", reachable: null }]);
  for (let i = 0; i < 3; i++) {
    const cycle = { ...w.deps, now: () => new Date(at.getTime() + i * CHECK_EVERY_MS) };
    const result = await runScheduledChecks(cycle);
    transitions.push(...result.integrations.map((t) => `${t.name}:${t.transition}:${t.failures}`));
  }
  assert.deepEqual(transitions, ["Redis:opened:3"]);
  w.deps.probes = [{ name: "Probes", run: async () => [{ name: "Redis", reachable: true }] }];
  const recovered = await runScheduledChecks({ ...w.deps, now: () => new Date(at.getTime() + 3 * CHECK_EVERY_MS) });
  assert.deepEqual(recovered.integrations.map((t) => [t.name, t.transition, t.failures]), [["Redis", "closed", 0]]);
  assert.equal(w.health.rows.get("integration:Database"), undefined);
});

test("a late provider check and a late probe group give no outcome, are named, and the others still write", async () => {
  const w = world([{ name: "Redis", reachable: false }], ["openai", "groq"]);
  w.deps.capMs = 20;
  w.deps.checkProvider = async (id: string): Promise<Outcome | null> => (id === "groq" ? new Promise(() => {}) : { ok: false, errorClass: "http_503" });
  w.deps.probes = [
    { name: "Hanging", run: () => new Promise(() => {}) },
    { name: "Probes", run: async () => [{ name: "Redis", reachable: false }] },
  ];
  const started = Date.now();
  const result = await runScheduledChecks(w.deps);
  assert.ok(Date.now() - started < 1_000, "the network part ends at the cap");
  assert.deepEqual(result.late.sort(), ["Hanging", "provider:groq"]);
  assert.equal(w.incidents.states.get("openai")?.failures, 1, "the on-time provider is written");
  assert.equal(w.incidents.states.get("groq"), undefined, "the late provider gives no outcome");
  assert.equal(w.health.rows.get("integration:Redis")?.consecutiveFailures, 1, "the on-time probe is written");
});

test("a provider with no free check is not reported as late", async () => {
  const w = world([], ["nvidia"]);
  w.deps.checkProvider = async (): Promise<Outcome | null> => null;
  assert.deepEqual((await runScheduledChecks(w.deps)).late, []);
  assert.equal(w.incidents.states.get("nvidia"), undefined);
});

test("one probe that cannot be recorded does not lose the others", async () => {
  const w = world([{ name: "Broken", reachable: false }, { name: "Redis", reachable: false }]);
  const step = w.health.repo.step;
  w.health.repo.step = async (key, when, decide) => {
    if (key === "integration:Broken") throw new Error("database");
    return step(key, when, decide);
  };
  await runScheduledChecks(w.deps);
  assert.equal(w.health.rows.get("integration:Redis")?.consecutiveFailures, 1);
});
