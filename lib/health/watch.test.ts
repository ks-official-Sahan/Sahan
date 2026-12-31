import assert from "node:assert/strict";
import { test } from "node:test";

import type { Rendered } from "@sahan-sac/email-kit/layout";

import { CHECK_EVERY_MS } from "./checks";
import { watchIntegrations, type Allowance, type WatchDeps, type WatchState } from "./watch";

function world() {
  const w = {
    at: Date.parse("2026-12-31T10:00:00Z"),
    state: null as WatchState | null,
    up: true as boolean | null,
    mailOk: true,
    allowance: { key: "k", name: "Brevo emails today", used: 0, limit: 300, effect: "Next provider." } as Allowance,
    reportedAt: undefined as number | null | undefined,
    mails: [] as string[],
    once: [] as string[],
  };
  const deps: WatchDeps = {
    now: () => w.at,
    read: async () => w.state,
    write: async (state) => void (w.state = structuredClone(state)),
    probes: [
      { name: "a", run: async () => [{ name: "Resend", reachable: w.up }] },
      { name: "b", run: async () => { throw new Error("probe"); } },
    ],
    allowances: async () => [w.allowance],
    usageReportedAt: async () => w.reportedAt,
    mail: async (message: Rendered) => {
      if (w.mailOk) w.mails.push(message.subject);
      return w.mailOk;
    },
    once: async (key) => void w.once.push(key),
    capMs: 50,
  };
  const pass = async () => {
    await watchIntegrations(deps);
    w.at += CHECK_EVERY_MS;
  };
  return { w, deps, pass };
}

test("the third failure in a row is mailed once, and the recovery once", async () => {
  const { w, pass } = world();
  w.up = false;
  await pass();
  await pass();
  assert.deepEqual(w.mails, []);
  await pass();
  await pass();
  assert.equal(w.mails.length, 1);
  assert.match(w.mails[0], /Down: Resend/);
  w.up = true;
  await pass();
  await pass();
  assert.equal(w.mails.length, 2);
  assert.match(w.mails[1], /Recovered: Resend/);
});

test("an email that fails to send is sent on the next pass", async () => {
  const { w, pass } = world();
  w.up = false;
  w.mailOk = false;
  for (let n = 0; n < 3; n++) await pass();
  w.mailOk = true;
  await pass();
  await pass();
  assert.equal(w.mails.length, 1);
});

test("a second run at the same time does not count the failure twice, and a service that is not set up is not counted", async () => {
  const { w, deps, pass } = world();
  w.up = false;
  await watchIntegrations(deps);
  await pass();
  assert.equal(w.state?.Resend.failures, 1);
  const none = world();
  none.w.up = null;
  await none.pass();
  assert.deepEqual(none.w.state, {});
});

test("an allowance is announced at 80% and at the limit", async () => {
  const { w, pass } = world();
  for (const used of [239, 240, 300]) {
    w.allowance = { ...w.allowance, used };
    await pass();
  }
  assert.deepEqual(w.once, ["allowance:k:near", "allowance:k:full"]);
});

test("a usage report that is a day late is announced; one that is not expected is not", async () => {
  const { w, pass } = world();
  await pass();
  w.reportedAt = w.at - 3_600_000;
  await pass();
  assert.deepEqual(w.once, []);
  w.reportedAt = w.at - 86_400_000;
  await pass();
  w.reportedAt = null;
  await pass();
  assert.deepEqual(w.once, ["neon-report-late", "neon-report-late"]);
});

test("Redis away stops only the service checks", async () => {
  const { w, deps } = world();
  w.allowance = { ...w.allowance, used: 300 };
  await watchIntegrations({ ...deps, read: async () => { throw new Error("redis"); } });
  assert.deepEqual(w.once, ["allowance:k:full"]);
});
