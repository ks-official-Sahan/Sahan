import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";

import type { FallbackArea } from "@/lib/settings/schema";

import { databaseOnHold, databaseResting, forgetNeonState, readNeonState, USAGE_KEY } from "./rest";
import { plantStores, setNeonLevel, usageAt, type CountingKv } from "./test-fakes";

const AREAS: FallbackArea[] = ["chat", "forms", "email", "jobs", "feeds", "pages"];
let kv: CountingKv;

beforeEach(() => {
  ({ kv } = plantStores());
});
afterEach(() => {
  delete process.env.NEON_BUDGET;
  delete process.env.NEXT_PHASE;
});

const resting = async () => Object.fromEntries(await Promise.all(AREAS.map(async (area) => [area, await databaseResting(area)])));

test("only the feeds rest before the first report, or at the normal level", async () => {
  assert.deepEqual(Object.values(await resting()), [false, false, false, false, true, false]);
  await setNeonLevel("normal");
  assert.deepEqual(Object.values(await resting()), [false, false, false, false, true, false]);
  assert.equal(await databaseOnHold(), false);
});

test("at the save level only the scheduled jobs and the feeds rest", async () => {
  await setNeonLevel("save");
  assert.deepEqual(await resting(), { chat: false, forms: false, email: false, jobs: true, feeds: true, pages: false });
});

test("the feeds use the database when switched off, on a paid plan, or without a shared Redis", async () => {
  await setNeonLevel("normal", { feeds: false });
  assert.equal(await databaseResting("feeds"), false);
  await setNeonLevel("normal");
  process.env.NEON_BUDGET = "off";
  assert.equal(await databaseResting("feeds"), false);
  delete process.env.NEON_BUDGET;
  plantStores({ redis: false });
  await setNeonLevel("normal");
  assert.equal(await databaseResting("feeds"), false);
});

test("at the stop level every area rests, except those switched off", async () => {
  await setNeonLevel("stop");
  assert.deepEqual(Object.values(await resting()), [true, true, true, true, true, true]);
  for (const area of AREAS) {
    await setNeonLevel("stop", { [area]: false });
    const now = await resting();
    for (const other of AREAS) assert.equal(now[other], other !== area, `${other} with ${area} off`);
  }
  // Switched off, the jobs do not rest at the save level either.
  await setNeonLevel("save", { jobs: false });
  assert.equal(await databaseResting("jobs"), false);
});

test("a build never rests", async () => {
  await setNeonLevel("stop");
  process.env.NEXT_PHASE = "phase-production-build";
  assert.equal(await databaseResting("pages"), false);
  assert.equal(await databaseResting("jobs"), false);
});

test("NEON_BUDGET=off forces the normal level and no hold", async () => {
  await setNeonLevel("hold");
  assert.equal(await databaseOnHold(), true);
  assert.equal(await databaseResting("chat"), true);
  process.env.NEON_BUDGET = " OFF ";
  forgetNeonState();
  const state = await readNeonState();
  assert.equal(state.level, "normal");
  assert.equal(state.hold, false);
  assert.equal(await databaseOnHold(), false);
  assert.equal(await databaseResting("chat"), false);
  assert.equal(await databaseResting("jobs"), false);
});

test("the answer is remembered for a minute, until forgetNeonState()", async () => {
  await setNeonLevel("stop");
  assert.equal(await databaseResting("chat"), true);
  const before = kv.commands;
  for (let index = 0; index < 20; index += 1) await databaseResting("chat");
  await databaseOnHold();
  assert.equal(kv.commands, before, "no Redis command while the answer is remembered");

  // A new report arrives on another instance: this one still has its answer.
  await kv.set(USAGE_KEY, { usage: usageAt(0.1), at: Date.now() });
  assert.equal(await databaseResting("chat"), true);
  // A minute later it asks again.
  assert.equal(await databaseResting("chat", Date.now() + 60_000), false);

  await kv.set(USAGE_KEY, { usage: usageAt(0.85), at: Date.now() });
  forgetNeonState();
  assert.equal(await databaseResting("chat"), true);
});

test("a report that cannot be read counts as none", async () => {
  await setNeonLevel("stop");
  kv.get = () => Promise.reject(new Error("redis down"));
  forgetNeonState();
  assert.equal((await readNeonState()).level, "normal");
});
