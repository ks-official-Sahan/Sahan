import assert from "node:assert/strict";
import { mock, test } from "node:test";

import { purgeRedisTag, readThrough, retryUnavailable } from "./cached";
import { MemoryKv } from "./memory";
import { kv } from "./redis";

// No Upstash env in tests, so kv is the in-memory store.

test("each purge starts a new generation that never repeats a used one", async () => {
  const seen = new Set<string>();
  for (let i = 0; i < 50; i++) {
    await purgeRedisTag("blog:list");
    const generation = await kv.get<string>("tagversion:blog:list");
    assert.equal(typeof generation, "string");
    assert.equal(seen.has(generation as string), false);
    seen.add(generation as string);
  }
});

test("readThrough caches null results and reloads after a purge", async () => {
  const store = new MemoryKv();
  let loads = 0;
  const load = async () => {
    loads += 1;
    await new Promise((resolve) => setTimeout(resolve, 5));
    return null;
  };
  assert.equal(await readThrough(store, ["t", "missing"], ["blog:list"], 60, load), null);
  assert.equal(loads, 1);
  assert.equal(await readThrough(store, ["t", "missing"], ["blog:list"], 60, load), null);
  assert.equal(loads, 1, "a cached null is a hit, not a miss");

  await store.set("tagversion:blog:list", "next-generation");
  assert.equal(await readThrough(store, ["t", "missing"], ["blog:list"], 60, load), null);
  assert.equal(loads, 2, "a new generation invalidates the cached value");
});

test("readThrough loads directly when Redis fails, and never throws for it", async () => {
  const broken = new MemoryKv();
  broken.get = async () => {
    throw new Error("redis down");
  };
  assert.equal(await readThrough(broken, ["t", "x"], ["tag"], 60, async () => 42), 42);
});

test("retryUnavailable retries a dropped connection, not a query error", async () => {
  let calls = 0;
  const value = await retryUnavailable(
    async () => {
      calls += 1;
      if (calls < 3) throw new Error("read ECONNRESET");
      return "ok";
    },
    3,
    0
  );
  assert.equal(value, "ok");
  assert.equal(calls, 3);

  let queries = 0;
  await assert.rejects(
    retryUnavailable(
      async () => {
        queries += 1;
        throw Object.assign(new Error("unique"), { code: "P2002" });
      },
      3,
      0
    ),
    /unique/
  );
  assert.equal(queries, 1);
});

const DOWN = new Error("Your project has exceeded the compute time quota.");

test("while the database is down, the last good copy answers", async () => {
  const store = new MemoryKv();
  let down = false;
  const load = async () => {
    if (down) throw DOWN;
    return "saved";
  };
  assert.equal(await readThrough(store, ["t", "outage"], ["tag"], 0, load), "saved");
  down = true;
  assert.equal(await readThrough(store, ["t", "outage"], ["tag"], 0, load), "saved");
  // Nothing kept for this key: the caller's own fallback decides.
  await assert.rejects(readThrough(store, ["t", "other"], ["tag"], 0, load), /quota/);
});

test("a copy from before a purge never comes back, and a query error is not hidden", async () => {
  const store = new MemoryKv();
  await readThrough(store, ["t", "unpublished"], ["tag"], 0, async () => "old");
  await assert.rejects(readThrough(store, ["t", "unpublished"], ["tag"], 0, async () => { throw new Error("bad column"); }), /bad column/);
  await store.set("tagversion:tag", "purged");
  await assert.rejects(readThrough(store, ["t", "unpublished"], ["tag"], 0, async () => { throw DOWN; }), /quota/);
});

test("a 'not found' answer is not kept past its normal time", async () => {
  let now = 0;
  const store = new MemoryKv(() => now);
  await readThrough(store, ["t", "slug"], ["tag"], 60, async () => null);
  now = 61_000;
  await assert.rejects(readThrough(store, ["t", "slug"], ["tag"], 60, async () => { throw DOWN; }), /quota/);
});

test("while the database rests an old copy answers, a missing one is read once, and a purge reads again", async () => {
  const store = new MemoryKv();
  const resting = async () => true;
  let loads = 0;
  const load = async () => `read ${(loads += 1)}`;
  const read = () => readThrough(store, ["t", "resting"], ["tag"], 0, load, resting);
  assert.equal(await read(), "read 1");
  assert.equal(await read(), "read 1");
  await store.set("tagversion:tag", "next-generation");
  assert.equal(await read(), "read 2");
  assert.equal(await readThrough(store, ["t", "resting"], ["tag"], 0, load), "read 3");
});

test("a copy is fresh for its whole life in one deployment, and for five minutes in another", async () => {
  mock.timers.enable({ apis: ["Date"], now: Date.now() });
  try {
    const store = new MemoryKv();
    let loads = 0;
    const read = (deployment?: string) => readThrough(store, ["t", "deploy"], ["tag"], 86_400, async () => `read ${(loads += 1)}`, undefined, deployment);
    assert.equal(await read("one"), "read 1");
    mock.timers.tick(23 * 3_600_000);
    assert.equal(await read("one"), "read 1");
    assert.equal(await read("two"), "read 2");
    mock.timers.tick(299_000);
    assert.equal(await read("one"), "read 2");
    mock.timers.tick(2_000);
    assert.equal(await read("one"), "read 3");
    // A purge still drops it at once.
    await store.set("tagversion:tag", "saved");
    assert.equal(await read("one"), "read 4");
  } finally {
    mock.timers.reset();
  }
});
