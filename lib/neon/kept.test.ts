import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";

import { resetEnvCache } from "@/lib/env";

import { forgetKept, keepFresh, keepSealed, kept, readSealed } from "./kept";
import { databaseResting } from "./rest";
import { dbDown, plantStores, setNeonLevel, type CountingKv } from "./test-fakes";

let kv: CountingKv;

beforeEach(async () => {
  ({ kv } = plantStores());
  await setNeonLevel("normal");
});

/** A row the database would give, and how often it was asked. */
function source<T>(first: T) {
  const state = { value: first, loads: 0, error: null as Error | null };
  const load = async () => {
    state.loads += 1;
    if (state.error) throw state.error;
    return state.value;
  };
  return { state, load };
}

test("while the database is used, every read asks it", async () => {
  const { state, load } = source("one");
  assert.equal(await kept("pages", ["row"], ["tag"], load), "one");
  state.value = "two";
  assert.equal(await kept("pages", ["row"], ["tag"], load), "two");
  assert.equal(state.loads, 2);
});

test("resting with no copy reads the database once, then serves the copy", async () => {
  await setNeonLevel("stop");
  const { state, load } = source({ id: "m1", at: new Date("2026-12-25T00:00:00.000Z") });
  const first = await kept("pages", ["row"], ["tag"], load);
  assert.equal(first.id, "m1");
  state.value = { id: "changed", at: new Date() };
  const again = await kept("pages", ["row"], ["tag"], load);
  assert.equal(again.id, "m1");
  assert.ok(again.at instanceof Date, "a date in the copy is still a date");
  assert.equal(state.loads, 1);

  // "Not found" is kept too: a made-up id must not wake the database on each request.
  const missing = source<string | null>(null);
  assert.equal(await kept("pages", ["missing"], ["tag"], missing.load), null);
  assert.equal(await kept("pages", ["missing"], ["tag"], missing.load), null);
  assert.equal(missing.state.loads, 1);
});

test("a copy made by keepFresh answers while resting, without the database", async () => {
  const { state, load } = source("before the rest");
  assert.equal(await keepFresh(["row"], ["tag"], load), "before the rest");
  await setNeonLevel("stop");
  // The level itself is asked once a minute (two commands), not for each read.
  await databaseResting("pages");
  const before = kv.commands;
  assert.equal(await kept("pages", ["row"], ["tag"], load), "before the rest");
  assert.equal(state.loads, 1);
  // The copy and its one tag.
  assert.equal(kv.commands - before, 2);
});

test("an area that is switched off keeps reading the database at the stop level", async () => {
  await setNeonLevel("stop", { feeds: false });
  const { state, load } = source("live");
  await kept("feeds", ["row"], ["tag"], load);
  await kept("feeds", ["row"], ["tag"], load);
  assert.equal(state.loads, 2);
});

test("a database that does not answer is replaced by the copy; any other error is thrown", async () => {
  const { state, load } = source("good");
  await keepFresh(["row"], ["tag"], load);
  state.error = dbDown();
  assert.equal(await kept("pages", ["row"], ["tag"], load), "good");

  state.error = new Error("column does not exist");
  await assert.rejects(kept("pages", ["row"], ["tag"], load), /column does not exist/);

  // No copy: the database's own error, never an empty answer.
  state.error = dbDown();
  await assert.rejects(kept("pages", ["never-read"], ["tag"], load), /reach database/);
});

test("forgetKept drops the copies under a tag, and only those", async () => {
  await setNeonLevel("stop");
  const client = source("active");
  const other = source("media");
  await kept("feeds", ["api-client", "k1"], ["api:clients"], client.load);
  await kept("pages", ["media", "m1"], ["media:links"], other.load);

  // The admin revoked the key: the copy must not outlive it.
  client.state.value = "revoked";
  await forgetKept("api:clients");
  assert.equal(await kept("feeds", ["api-client", "k1"], ["api:clients"], client.load), "revoked");
  assert.equal(client.state.loads, 2);
  await kept("pages", ["media", "m1"], ["media:links"], other.load);
  assert.equal(other.state.loads, 1);
});

test("with maxAgeSeconds an older copy is read again even while resting", async () => {
  mock.timers.enable({ apis: ["Date"], now: Date.now() });
  try {
    await setNeonLevel("stop");
    const { state, load } = source("active");
    const read = () => kept("feeds", ["api-client", "k1"], ["api:clients"], load, 600);
    await read();
    mock.timers.tick(599_000);
    state.value = "revoked";
    assert.equal(await read(), "active");
    assert.equal(state.loads, 1);

    mock.timers.tick(2_000);
    assert.equal(await read(), "revoked");
    assert.equal(state.loads, 2);

    // Too old and the database does not answer: the old copy is better than a refusal.
    mock.timers.tick(601_000);
    state.error = dbDown();
    assert.equal(await read(), "revoked");

    // Without maxAgeSeconds the copy answers at any age.
    const media = source("media");
    await kept("pages", ["media", "m1"], ["media:links"], media.load);
    mock.timers.tick(30 * 86_400_000);
    await setNeonLevel("stop");
    await kept("pages", ["media", "m1"], ["media:links"], media.load);
    assert.equal(media.state.loads, 1);
  } finally {
    mock.timers.reset();
  }
});

test("the copy in Redis is sealed", async () => {
  await setNeonLevel("stop");
  const stored: unknown[] = [];
  const set = kv.set.bind(kv);
  kv.set = (key, value, options) => (stored.push(value), set(key, value, options));
  await kept("chat", ["visitor"], ["tag"], async () => ({ email: "ada@example.com" }));
  await keepSealed("chat:live:abc", { turns: ["ada@example.com"] }, 60);
  assert.equal(stored.length, 2);
  for (const value of stored) {
    assert.equal(typeof value, "string");
    assert.match(value as string, /^v1\./);
    assert.equal((value as string).includes("ada"), false);
  }
  assert.deepEqual(await readSealed("chat:live:abc"), { turns: ["ada@example.com"] });
  assert.equal(await readSealed("chat:live:none"), null);
});

test("a copy sealed with an older secret is read again, not trusted and not fatal", async () => {
  await setNeonLevel("stop");
  const { state, load } = source("row");
  await kept("pages", ["row"], ["tag"], load);
  await keepSealed("chat:live:abc", "old", 60);
  process.env.INTERNAL_SIGNING_SECRET = "n".repeat(40);
  resetEnvCache();
  assert.equal(await kept("pages", ["row"], ["tag"], load), "row");
  assert.equal(state.loads, 2);
  assert.equal(await readSealed("chat:live:abc"), null);
});

test("with no secret or no Redis answer the database is read, resting or not", async () => {
  await setNeonLevel("stop");
  const { state, load } = source("row");
  kv.get = () => Promise.reject(new Error("fetch failed"));
  assert.equal(await kept("pages", ["row"], ["tag"], load), "row");
  assert.equal(await kept("pages", ["row"], ["tag"], load), "row");
  assert.equal(state.loads, 2);

  ({ kv } = plantStores());
  await setNeonLevel("stop");
  delete process.env.INTERNAL_SIGNING_SECRET;
  resetEnvCache();
  assert.equal(await kept("pages", ["row"], ["tag"], load), "row");
  assert.equal(state.loads, 3);
  assert.equal(await readSealed("anything"), null);
  await keepSealed("anything", 1, 60);
});
