import assert from "node:assert/strict";
import { test } from "node:test";

import { BCRYPT_COST, hashPassword, loadBcrypt, verifyPassword } from "./password";

const PLAIN = "Correct-Horse-9";

test("the default backend is native and writes a cost-12 $2b$ hash", async () => {
  assert.equal((await loadBcrypt()).backend, "native");
  const hash = await hashPassword(PLAIN);
  assert.match(hash, new RegExp(`^\\$2b\\$${BCRYPT_COST}\\$`));
  assert.equal(await verifyPassword(PLAIN, hash), true);
  assert.equal(await verifyPassword("wrong", hash), false);
});

test("a missing native binary falls back to bcryptjs, and each verifies the other's hashes", async () => {
  const fallback = await loadBcrypt(() => Promise.reject(new Error("no prebuilt binary")));
  assert.equal(fallback.backend, "js");
  const fromJs = await fallback.hash(PLAIN, 4);
  const fromNative = await hashPassword(PLAIN, 4);
  assert.equal(await verifyPassword(PLAIN, fromJs), true);
  assert.equal(await fallback.verify(PLAIN, fromNative), true);
  assert.equal(await fallback.verify("wrong", fromNative), false);
});

test("a malformed hash verifies false instead of throwing", async () => {
  assert.equal(await verifyPassword(PLAIN, "not-a-hash"), false);
});

test("the bcryptjs fallback runs one hash at a time", async () => {
  const fallback = await loadBcrypt(() => Promise.reject(new Error("no prebuilt binary")));
  const hash = await hashPassword(PLAIN, 4);
  const order: string[] = [];
  const results = await Promise.all([
    fallback.hash(PLAIN, 4).then(() => order.push("a")),
    fallback.verify(PLAIN, hash).then((ok) => (order.push("b"), ok)),
  ]);
  assert.deepEqual(order, ["a", "b"]);
  assert.equal(results[1], true);
});

// Regression: bcryptjs never settles for cost 99, which jammed the fallback queue.
test("an out-of-range cost rejects before it reaches either backend", async () => {
  for (const cost of [3, 32, 99, 12.5]) await assert.rejects(hashPassword(PLAIN, cost), RangeError);
  assert.match(await hashPassword(PLAIN, 4), /^\$2b\$04\$/);
});
