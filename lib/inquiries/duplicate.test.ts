import assert from "node:assert/strict";
import { test } from "node:test";

import { MemoryKv } from "@/lib/cache/memory";

import { alreadySent, sentKey, type DuplicateDeps } from "./duplicate";

const KEY = sentKey("contact", "ada@example.com", "Hello there", "ip-hash");

function fakes(options: { resting?: boolean; redis?: boolean } = {}) {
  const kv = new MemoryKv();
  const deps = { databaseResting: async () => options.resting ?? false, kv, kvBackend: () => (options.redis === false ? "memory" : "upstash") } as unknown as DuplicateDeps;
  return { deps, kv };
}

const down = async (): Promise<boolean> => {
  throw new Error("Your project has exceeded the compute time quota.");
};

test("the key holds a hash only, and differs with any part", () => {
  assert.match(KEY, /^contact:sent:[0-9a-f]{64}$/);
  assert.notEqual(KEY, sentKey("contact", "ada@example.com", "Hello there", "other-ip"));
  // The parts are kept apart, so moving text from one to the next is another post.
  assert.notEqual(sentKey("f", "ab", "c"), sentKey("f", "a", "bc"));
});

test("the database answers while it works, and nothing is claimed in Redis", async () => {
  const f = fakes();
  assert.equal(await alreadySent(KEY, 600, async () => true, f.deps), true);
  assert.equal(await alreadySent(KEY, 600, async () => false, f.deps), false);
  assert.equal(await f.kv.get(KEY), null);
});

test("while the database rests it is not asked: the first post claims the key and a repeat finds it", async () => {
  const f = fakes({ resting: true });
  const never = async () => assert.fail("the database must not be asked");
  assert.equal(await alreadySent(KEY, 600, never, f.deps), false);
  assert.equal(await alreadySent(KEY, 600, never, f.deps), true);
  // The caller releases the claim of a post it could not store.
  await f.kv.del(KEY);
  assert.equal(await alreadySent(KEY, 600, never, f.deps), false);
});

test("a database that does not answer hands the check to Redis; any other error is thrown", async () => {
  const f = fakes();
  assert.equal(await alreadySent(KEY, 600, down, f.deps), false);
  assert.equal(await alreadySent(KEY, 600, down, f.deps), true);
  await assert.rejects(alreadySent(KEY, 600, async () => Promise.reject(new Error("bug")), f.deps), /bug/);
});

test("resting without Redis asks the database, which then takes the write too", async () => {
  const f = fakes({ resting: true, redis: false });
  assert.equal(await alreadySent(KEY, 600, async () => true, f.deps), true);
});
