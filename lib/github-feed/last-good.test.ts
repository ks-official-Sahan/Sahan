import assert from "node:assert/strict";
import { test } from "node:test";

import { assertNoBackoff, BACKOFF_SECONDS, isLastGoodCopy, loadWithLastGood, rememberLastGood } from "./last-good";

test("a copy fetched minutes ago is the last good copy, one fetched just now is not", () => {
  const now = Date.parse("2026-12-28T12:00:00Z");
  assert.equal(isLastGoodCopy("2026-12-28T11:59:50Z", now), false);
  assert.equal(isLastGoodCopy("2026-12-28T11:00:00Z", now), true);
});

function memoryStore() {
  const data = new Map<string, unknown>();
  const ttls = new Map<string, number | undefined>();
  return {
    data,
    ttls,
    get: async <T>(key: string) => (data.has(key) ? (data.get(key) as T) : null),
    set: async (key: string, value: unknown, options?: { ttlSeconds?: number; nx?: boolean }) => {
      if (options?.nx && data.has(key)) return false;
      data.set(key, value);
      ttls.set(key, options?.ttlSeconds);
      return true;
    },
  };
}

const fail = async (): Promise<string> => {
  throw new Error("GitHub down");
};
const noop = () => {};

test("a fresh fetch is returned as is", async () => {
  const store = memoryStore();
  assert.equal(await loadWithLastGood(store, "k", async () => "fresh", noop), "fresh");
});

test("a failed fetch serves the last good copy, reports it and starts a backoff", async () => {
  const store = memoryStore();
  await rememberLastGood(store, "k", "old");
  const reported: unknown[] = [];
  const value = await loadWithLastGood(store, "k", fail, (error) => reported.push(error));
  assert.equal(value, "old");
  assert.equal(reported.length, 1);
  assert.equal(store.ttls.get("k:backoff"), BACKOFF_SECONDS);
});

test("during the backoff a miss fails fast, so GitHub is not called again", async () => {
  const store = memoryStore();
  await rememberLastGood(store, "k", "old");
  await loadWithLastGood(store, "k", fail, noop);
  let calls = 0;
  const value = await loadWithLastGood(
    store,
    "k",
    async () => {
      await assertNoBackoff(store, "k");
      calls += 1;
      return "fresh";
    },
    noop
  );
  assert.equal(value, "old");
  assert.equal(calls, 0);
});

test("a miss that fails on the backoff does not extend it", async () => {
  const store = memoryStore();
  await store.set("k:backoff", "first");
  await rememberLastGood(store, "k", "old");
  await loadWithLastGood(store, "k", fail, noop);
  assert.equal(store.data.get("k:backoff"), "first");
});

test("with no copy the error reaches the caller", async () => {
  await assert.rejects(loadWithLastGood(memoryStore(), "k", fail, noop), /GitHub down/);
});

test("a broken store never blocks a fresh fetch", async () => {
  const down = async () => {
    throw new Error("redis down");
  };
  const broken = { get: down, set: down };
  await assertNoBackoff(broken, "k");
  assert.equal(await loadWithLastGood(broken, "k", async () => "fresh", noop), "fresh");
});
