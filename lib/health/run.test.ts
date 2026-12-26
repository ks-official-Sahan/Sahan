import assert from "node:assert/strict";
import { test } from "node:test";

import type { Rendered } from "@sahan-sac/email-kit/layout";

import { limitAlertsFrom, purposeAlerts } from "./alerts";
import { fakeHealthState, fakeIncidents, serialTransact } from "./test-fakes";
import { runHealthPass, runMonitorsAndHealth, type HealthDeps } from "./run";
import { CHECK_EVERY_MS, withinCap } from "./checks";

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
      probes: [],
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
      // Only delivered emails are recorded; a failed send returns false, as the real sender does.
      if (mailOk) mails.push(message);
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
  assert.match(down[0].text, /OpenAI: Failing, last error timeout/);
  assert.match(down[0].text, /Groq: Failing, last error http_503/);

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
  assert.equal(w.mails.filter((m) => m.subject.startsWith("Limit at")).length, 1, "delivered once, on the next pass");
  assert.equal(w.health.claims.size, 1);
});

test("a purpose email that fails to send is sent again on the next pass, and not twice when sending works", async () => {
  const w = world();
  w.incidents.incidents.push({ providerId: "openai", startedAt: at, lastError: "timeout", endedAt: null }, { providerId: "groq", startedAt: at, lastError: "timeout", endedAt: null });
  w.failMail();
  await runHealthPass(w.deps);
  assert.equal(w.health.rows.get("purpose:blog")?.alertState ?? null, null, "state given back");
  w.fixMail();
  await runHealthPass(w.deps);
  await runHealthPass(w.deps);
  assert.equal(w.mails.filter((m) => m.subject.startsWith("No AI provider")).length, 1, "the failed try is not delivered; the next pass sends it once");
});

test("an integration that fails three times in a row, whose email fails, is announced on the next failure", async () => {
  const w = world();
  const pass = (reachable: boolean, n: number) => ({ ...w.deps, schedule: { ...w.deps.schedule, now: () => new Date(at.getTime() + n * CHECK_EVERY_MS), probes: [{ name: "Probes", run: async () => [{ name: "Redis", reachable }] }] } });
  for (let n = 0; n < 2; n++) await runHealthPass(pass(false, n));
  w.failMail();
  await runHealthPass(pass(false, 2));
  assert.equal(w.mails.filter((m) => m.subject.startsWith("Down: Redis")).length, 0);
  assert.equal(w.health.rows.get("integration:Redis")?.alertState, "up", "state given back to its previous value");
  w.fixMail();
  await runHealthPass(pass(false, 3));
  await runHealthPass(pass(false, 4));
  assert.equal(w.mails.filter((m) => m.subject.startsWith("Down: Redis")).length, 1, "sent once, on the next failure");
});

test("an integration recovery whose email fails is announced on the next success, and not twice", async () => {
  const w = world();
  const pass = (reachable: boolean, n: number) => ({ ...w.deps, schedule: { ...w.deps.schedule, now: () => new Date(at.getTime() + n * CHECK_EVERY_MS), probes: [{ name: "Probes", run: async () => [{ name: "Redis", reachable }] }] } });
  for (let n = 0; n < 3; n++) await runHealthPass(pass(false, n));
  w.failMail();
  await runHealthPass(pass(true, 3));
  assert.equal(w.health.rows.get("integration:Redis")?.alertState, "down", "state given back to down");
  w.fixMail();
  await runHealthPass(pass(true, 4));
  await runHealthPass(pass(true, 5));
  assert.equal(w.mails.filter((m) => m.subject.startsWith("Recovered: Redis")).length, 1);
});

test("a hanging check is cut off at the cap, and the rest of the pass still runs", async () => {
  const w = world({ checkProvider: () => new Promise(() => {}) });
  w.deps.schedule.capMs = 20;
  const summary = await runHealthPass(w.deps);
  assert.deepEqual(summary.checks?.late, ["provider:openai", "provider:groq"]);
  assert.equal(summary.limitAlerts, 1, "limits are still checked");
});

test("the monitors finish while the health pass is still waiting on a check", async () => {
  const w = world({ checkProvider: () => new Promise(() => {}) });
  w.deps.schedule.capMs = 200;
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

test("when the monitors throw, the health pass is still awaited before the error reaches the caller", async () => {
  let healthDone = false;
  await assert.rejects(
    runMonitorsAndHealth(
      async () => {
        throw new Error("monitors broke");
      },
      async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
        healthDone = true;
      },
    ),
    /monitors broke/,
  );
  assert.equal(healthDone, true);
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
  assert.equal(CHECK_EVERY_MS, 25 * 60_000);
});

test("scheduled checks that fail as a whole do not stop the purpose and limit alerts", async () => {
  const w = world();
  w.deps.schedule.claimClock = async () => {
    throw new Error("database");
  };
  const summary = await runHealthPass(w.deps);
  assert.equal(summary.checks, null);
  assert.equal(summary.limitAlerts, 1);
});
