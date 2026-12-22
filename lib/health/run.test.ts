import assert from "node:assert/strict";
import { test } from "node:test";

import type { Rendered } from "@sahan-sac/email-kit/layout";

import { limitAlertsFrom, purposeAlerts } from "./alerts";
import { fakeHealthState, fakeIncidents, serialTransact } from "./test-fakes";
import { runHealthPass, runMonitorsAndHealth, withinCap, type HealthDeps } from "./run";
import { CHECK_EVERY_MS } from "./checks";

const at = new Date("2026-12-22T10:00:00Z");
const DAY = 24 * 60 * 60_000;

function world(opts: { checkProvider?: (id: string) => Promise<{ ok: false; errorClass: string } | { ok: true } | null> } = {}) {
  const incidents = fakeIncidents();
  const health = fakeHealthState();
  const mails: Rendered[] = [];
  const transact = serialTransact({ aiIncidents: incidents.repo, healthState: health.repo } as never);
  let mailOk = true;
  const deps: HealthDeps = {
    now: () => at,
    schedule: {
      now: () => at,
      transact,
      claimClock: health.repo.claimClock,
      providerIds: async () => ["openai", "groq"],
      checkProvider: opts.checkProvider ?? (async () => null),
      integrations: async () => [],
    },
    purposes: async () => [
      { purpose: "blog", providerIds: ["openai", "groq"] },
      { purpose: "chat", providerIds: [] },
    ],
    open: () => incidents.repo.open(),
    meters: async () => [{ providerId: "groq", model: null, period: "daily", metric: "requests", percent: 85, state: "near" }],
    transact,
    healthState: health.repo,
    providerName: (id) => (id === "openai" ? "OpenAI" : id === "groq" ? "Groq" : id),
    mail: async (message) => {
      mails.push(message);
      return mailOk;
    },
  };
  return { incidents, health, mails, deps, failMail: () => (mailOk = false), fixMail: () => (mailOk = true) };
}

test("a purpose with no working provider is announced once, and its recovery once more", async () => {
  const w = world();
  w.incidents.incidents.push(
    { providerId: "openai", startedAt: at, lastError: "timeout", endedAt: null },
    { providerId: "groq", startedAt: at, lastError: "http_503", endedAt: null },
  );
  w.incidents.states.set("openai", { failures: 3, open: true });
  w.incidents.states.set("groq", { failures: 3, open: true });
  await runHealthPass(w.deps);
  await runHealthPass(w.deps);
  const down = w.mails.filter((m) => m.subject.startsWith("No AI provider"));
  assert.equal(down.length, 1);
  assert.match(down[0].text, /Blog/);
  assert.match(down[0].text, /OpenAI: failing, last error timeout/);
  assert.match(down[0].text, /Groq: failing, last error http_503/);

  w.incidents.incidents.length = 0;
  await runHealthPass(w.deps);
  await runHealthPass(w.deps);
  assert.equal(w.mails.filter((m) => m.subject.startsWith("AI provider back")).length, 1);
});

test("a purpose with one provider left still working is not down, and sends nothing", async () => {
  const w = world();
  w.incidents.incidents.push({ providerId: "openai", startedAt: at, lastError: "timeout", endedAt: null });
  await runHealthPass(w.deps);
  assert.equal(w.mails.filter((m) => m.subject.startsWith("No AI provider")).length, 0);
});

test("two passes at once send one 80% limit email for a limit and period", async () => {
  const w = world();
  await Promise.all([runHealthPass(w.deps), runHealthPass(w.deps)]);
  assert.equal(w.mails.filter((m) => m.subject.startsWith("Limit at 85%")).length, 1);
  // The same day: nothing more. The next day is a new period: one more.
  await runHealthPass(w.deps);
  assert.equal(w.mails.filter((m) => m.subject.startsWith("Limit at")).length, 1);
  await runHealthPass({ ...w.deps, now: () => new Date(at.getTime() + DAY) });
  assert.equal(w.mails.filter((m) => m.subject.startsWith("Limit at")).length, 2);
});

test("a limit email that fails to send is tried again on the next pass", async () => {
  const w = world();
  w.failMail();
  await runHealthPass(w.deps);
  w.fixMail();
  await runHealthPass(w.deps);
  assert.equal(w.mails.filter((m) => m.subject.startsWith("Limit at")).length, 2);
  assert.equal(w.health.claims.size, 1);
});

test("a hanging check is cut off at the cap, and the rest of the pass still runs", async () => {
  const w = world({ checkProvider: () => new Promise(() => {}) });
  w.deps.checkCapMs = 20;
  const summary = await runHealthPass(w.deps);
  assert.equal(summary.checks, null);
  assert.equal(summary.limitAlerts, 1, "limits are still checked");
});

test("the monitors finish while the health pass is still waiting on a check", async () => {
  const w = world({ checkProvider: () => new Promise(() => {}) });
  w.deps.checkCapMs = 200;
  let healthDone = false;
  let healthSeen: boolean | null = null;
  const result = await runMonitorsAndHealth(
    async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      healthSeen = healthDone;
      return { checked: 3 };
    },
    async () => {
      await runHealthPass(w.deps);
      healthDone = true;
    },
  );
  assert.deepEqual(result, { checked: 3 });
  assert.equal(healthSeen, false, "the monitors' result was not held back by the health pass");
});

test("a health pass that throws leaves the monitors' result untouched", async () => {
  const result = await runMonitorsAndHealth(async () => ({ checked: 1 }), async () => {
    throw new Error("nope");
  });
  assert.deepEqual(result, { checked: 1 });
});

test("withinCap returns null when the work is slower than the cap", async () => {
  assert.equal(await withinCap(new Promise(() => {}), 5), null);
  assert.equal(await withinCap(Promise.resolve(7), 1_000), 7);
});

test("purposeAlerts with no providers configured changes nothing", async () => {
  const health = fakeHealthState();
  const incidents = fakeIncidents();
  const transact = serialTransact({ aiIncidents: incidents.repo, healthState: health.repo } as never);
  const out = await purposeAlerts({ purposes: [{ purpose: "chat", providerIds: [] }], open: [], at, transact });
  assert.deepEqual(out, []);
  assert.equal(health.rows.size, 0);
});

test("limitAlertsFrom keys each limit by its period, so a new day or month is a new email", () => {
  const meters = [{ providerId: "groq", model: "m", period: "monthly" as const, metric: "tokens" as const, percent: 80, state: "near" as const }, { providerId: "groq", model: null, period: "daily" as const, metric: "cost" as const, percent: 50, state: "ok" as const }];
  const first = limitAlertsFrom(meters, at);
  assert.equal(first.length, 1);
  assert.equal(first[0].key, "limit:groq:m:monthly:tokens:2026-12-01");
  assert.equal(limitAlertsFrom(meters, new Date("2027-01-02T00:00:00Z"))[0].key, "limit:groq:m:monthly:tokens:2027-01-01");
  assert.equal(CHECK_EVERY_MS, 30 * 60_000);
});
