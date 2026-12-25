import assert from "node:assert/strict";
import { test } from "node:test";

import { MemoryKv } from "@/lib/cache/memory";

import { createViewGate, VIEWS_PER_ADDRESS_PER_MINUTE, VIEWS_PER_INSTANCE_PER_DAY } from "./gate";

test("one address is held to its minute limit, others are not, and the limit resets", async () => {
  let now = 0;
  const allow = createViewGate(new MemoryKv(() => now));
  for (let i = 0; i < VIEWS_PER_ADDRESS_PER_MINUTE; i++) assert.equal(await allow("1.1.1.1"), true);
  assert.equal(await allow("1.1.1.1"), false);
  assert.equal(await allow("2.2.2.2"), true);
  now += 61_000;
  assert.equal(await allow("1.1.1.1"), true);
});

test("many addresses together stop at the daily ceiling, and refused views take no memory", async () => {
  let now = 0;
  const store = new MemoryKv(() => now);
  const allow = createViewGate(store);
  for (let i = 0; i < VIEWS_PER_INSTANCE_PER_DAY; i++) assert.equal(await allow(`ip-${i}`), true);
  const size = store.size();
  assert.equal(await allow("one-more"), false);
  assert.equal(store.size(), size);
  now += 86_401_000;
  assert.equal(await allow("one-more"), true);
});
