import assert from "node:assert/strict";
import { test } from "node:test";

import { seal, unseal } from "./seal";

const SECRET = "a".repeat(40);

test("dates, maps, sets, buffers and missing fields keep their type", () => {
  const value = { at: new Date("2026-12-25T10:00:00.000Z"), map: new Map([["a", 1]]), set: new Set(["x"]), bytes: Buffer.from("hello"), missing: undefined, none: null };
  const back = unseal<typeof value>(seal(value, SECRET), SECRET);
  assert.ok(back.at instanceof Date);
  assert.equal(back.at.getTime(), value.at.getTime());
  assert.deepEqual(back.map, value.map);
  assert.deepEqual(back.set, value.set);
  assert.equal(Buffer.from(back.bytes).toString(), "hello");
  assert.ok("missing" in back && back.missing === undefined);
  assert.equal(back.none, null);
});

test("another secret does not open it", () => {
  assert.throws(() => unseal(seal({ a: 1 }, SECRET), "b".repeat(40)));
});

test("altered bytes do not open", () => {
  const [version, iv, tag, body] = seal({ message: "x".repeat(200) }, SECRET).split(".");
  const bytes = Buffer.from(body, "base64url");
  bytes[bytes.length >> 1] ^= 1;
  assert.throws(() => unseal([version, iv, tag, bytes.toString("base64url")].join("."), SECRET));
  // A cut value is refused too.
  assert.throws(() => unseal([version, iv, tag].join("."), SECRET));
});

test("the sealed text shows nothing of the value, and differs each time", () => {
  const message = "ada@example.com wants a quote";
  const sealed = seal({ message }, SECRET);
  for (const text of [sealed, ...sealed.split(".").map((part) => Buffer.from(part, "base64url").toString("latin1"))]) {
    assert.equal(text.includes("ada@example.com"), false);
    assert.equal(text.includes("quote"), false);
  }
  assert.notEqual(seal({ message }, SECRET), sealed);
});
