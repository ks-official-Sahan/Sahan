import assert from "node:assert/strict";
import { test } from "node:test";

import { attemptOutcomes, recordOutcomes, type HealthTx, type Transact } from "./record";
import { fakeHealthState, fakeIncidents, serialTransact } from "./test-fakes";

const at = new Date("2026-12-22T10:00:00Z");

function txOver(incidents: ReturnType<typeof fakeIncidents>, health: ReturnType<typeof fakeHealthState>): HealthTx {
  return { aiIncidents: incidents.repo, healthState: health.repo } as unknown as HealthTx;
}

test("attemptOutcomes keeps only the attempts that say something about a Provider's health, under its group", () => {
  const outcomes = attemptOutcomes([
    { group: "openai", provider: "openai-model", ok: true },
    { provider: "groq", ok: false, errorClass: "http_503" },
    { provider: "groq", ok: false, errorClass: "http_429" },
    { provider: "gemini", ok: false, errorClass: "refused" },
    { provider: "gemini", ok: false, errorClass: "timeout" },
  ]);
  assert.deepEqual(outcomes, [
    { providerId: "openai", outcome: { ok: true } },
    { providerId: "groq", outcome: { ok: false, errorClass: "http_503" } },
    { providerId: "gemini", outcome: { ok: false, errorClass: "timeout" } },
  ]);
});

test("two failures that arrive together open one incident, not two", async () => {
  // Two failures already counted: the next two arrive at the same moment.
  const incidents = fakeIncidents();
  const health = fakeHealthState();
  incidents.states.set("groq", { failures: 2, open: false });
  const transact = serialTransact(txOver(incidents, health));
  const failure = { providerId: "groq", outcome: { ok: false as const, errorClass: "timeout" } };

  const [first, second] = await Promise.all([
    recordOutcomes([failure], at, "request", transact),
    recordOutcomes([failure], at, "request", transact),
  ]);

  assert.deepEqual(first, [{ providerId: "groq", transition: "opened" }]);
  assert.deepEqual(second, [], "the second failure sees the open incident and opens nothing");
  assert.equal(incidents.incidents.length, 1);
  assert.equal(incidents.states.get("groq")?.failures, 4);
});

test("a success that arrives with a failure closes the incident once", async () => {
  const incidents = fakeIncidents();
  const health = fakeHealthState();
  incidents.states.set("groq", { failures: 3, open: true });
  incidents.incidents.push({ providerId: "groq", startedAt: at, lastError: "timeout", endedAt: null });
  const transact = serialTransact(txOver(incidents, health));

  const [a, b] = await Promise.all([
    recordOutcomes([{ providerId: "groq", outcome: { ok: true } }], at, "check", transact),
    recordOutcomes([{ providerId: "groq", outcome: { ok: true } }], at, "request", transact),
  ]);
  assert.deepEqual([...a, ...b], [{ providerId: "groq", transition: "closed" }]);
  assert.equal(incidents.incidents[0].endedAt?.toISOString(), at.toISOString());
});

test("each provider has its own short transaction, so opposite-order batches never wait on each other", async () => {
  const incidents = fakeIncidents();
  const health = fakeHealthState();
  const seen: string[][] = [];
  const base = serialTransact(txOver(incidents, health));
  // Records which providers each transaction touches: one per transaction.
  const transact: Transact = (fn) =>
    base((tx) => {
      const touched: string[] = [];
      const spy = { ...tx, aiIncidents: { ...tx.aiIncidents, recordOutcome: (id: string, o: Parameters<typeof tx.aiIncidents.recordOutcome>[1], at: Date, s: Parameters<typeof tx.aiIncidents.recordOutcome>[3]) => { touched.push(id); return tx.aiIncidents.recordOutcome(id, o, at, s); } } } as HealthTx;
      return fn(spy).finally(() => seen.push(touched));
    });
  const fail = { ok: false as const, errorClass: "timeout" };
  await Promise.all([
    recordOutcomes([{ providerId: "A", outcome: fail }, { providerId: "B", outcome: fail }], at, "request", transact),
    recordOutcomes([{ providerId: "B", outcome: fail }, { providerId: "A", outcome: fail }], at, "request", transact),
  ]);
  assert.ok(seen.every((touched) => touched.length === 1), JSON.stringify(seen));
  assert.equal(incidents.states.get("A")?.failures, 2);
  assert.equal(incidents.states.get("B")?.failures, 2);
});

test("one provider's failed transaction does not drop the others", async () => {
  const incidents = fakeIncidents();
  const health = fakeHealthState();
  const base = serialTransact(txOver(incidents, health));
  const transact: Transact = base;
  let calls = 0;
  const flaky: Transact = (fn) => {
    calls++;
    if (calls === 1) return Promise.reject(new Error("write failed"));
    return transact(fn);
  };
  const out = await recordOutcomes(
    [
      { providerId: "A", outcome: { ok: false, errorClass: "timeout" } },
      { providerId: "B", outcome: { ok: false, errorClass: "timeout" } },
    ],
    at,
    "request",
    flaky,
  );
  assert.deepEqual(out, []);
  assert.equal(incidents.states.get("A"), undefined);
  assert.equal(incidents.states.get("B")?.failures, 1);
});
