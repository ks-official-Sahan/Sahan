import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { kv } from "@/lib/cache/redis";
import { isDbUnavailable } from "@/lib/data";

import { DatabaseResting, LEVEL_KEY, databaseResting, forgetNeonLevel, readNeonLevel } from "./rest";

afterEach(async () => {
  delete process.env.NEON_BUDGET;
  await kv.del(LEVEL_KEY);
  forgetNeonLevel();
});

test("the database rests at level stop only, and the answer is asked for once a minute", async () => {
  const start = Date.now();
  assert.equal(await databaseResting(start), false);
  await kv.set(LEVEL_KEY, "stop");
  assert.equal(await databaseResting(start + 59_000), false);
  assert.equal(await databaseResting(start + 61_000), true);
  await kv.set(LEVEL_KEY, "save");
  assert.equal(await databaseResting(start + 122_000), false);
});

test("a paid plan turns the guard off", async () => {
  await kv.set(LEVEL_KEY, "stop");
  process.env.NEON_BUDGET = "off";
  assert.equal(await readNeonLevel(), "normal");
  assert.equal(await databaseResting(), false);
});

test("a refused read counts as an unavailable database", () => {
  assert.equal(isDbUnavailable(new DatabaseResting()), true);
});
