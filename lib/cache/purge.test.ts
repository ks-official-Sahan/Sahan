import assert from "node:assert/strict";
import { test } from "node:test";

import { MemoryKv } from "./memory";
import { purgeTags, retryPurge } from "./purge";
import { setOnBoth } from "./redis";

const failing = (tags: Set<string>) => async (tag: string) => {
  if (tags.has(tag)) throw new Error("redis down");
};
const noWait = async () => {};

test("purgeTags names only the tags that failed", async () => {
  assert.deepEqual(await purgeTags(["a", "b", "c"], failing(new Set(["b"]))), ["b"]);
});

test("retryPurge tries only what is left and stops once it is purged", async () => {
  const down = new Set(["b"]);
  const tried: string[] = [];
  const purge = async (tag: string) => {
    tried.push(tag);
    if (down.has(tag)) {
      down.delete(tag);
      throw new Error("redis down");
    }
  };
  assert.equal(await retryPurge(["a", "b"], purge, noWait), true);
  assert.deepEqual(tried, ["a", "b", "b"]);
});

test("retryPurge gives up with false when Redis stays down", async () => {
  assert.equal(await retryPurge(["a"], failing(new Set(["a"])), noWait), false);
});

test("setOnBoth writes the fallback, and rejects when the primary fails or hangs", async () => {
  const fallback = new MemoryKv();
  const broken = new MemoryKv();
  broken.set = async () => {
    throw new Error("redis down");
  };
  await assert.rejects(setOnBoth(broken, fallback, "k", "v"), /redis down/);
  assert.equal(await fallback.get("k"), "v");

  const hung = new MemoryKv();
  hung.set = () => new Promise<boolean>(() => {});
  await assert.rejects(setOnBoth(hung, fallback, "k", "v2", {}, 5), /timed out/);

  const primary = new MemoryKv();
  await setOnBoth(primary, fallback, "k", "v3");
  assert.equal(await primary.get("k"), "v3");
});
