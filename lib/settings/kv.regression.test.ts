import assert from "node:assert/strict";
import { test } from "node:test";

import { kv } from "@/lib/cache/redis";

import { writeKvSetting } from "./kv";

// Regression bdab05f: writeKvSetting passed a TTL, so an expired mirror key silently turned maintenance or the IP allowlist off.
test("writeKvSetting stores the mirror with no expiry argument", async () => {
  const original = kv.set;
  const calls: unknown[][] = [];
  kv.set = (async (...args: unknown[]) => {
    calls.push(args);
    return true;
  }) as unknown as typeof kv.set;
  try {
    await writeKvSetting("maintenance", { enabled: false, reason: "" });
  } finally {
    kv.set = original;
  }
  assert.equal(calls.length, 1);
  assert.equal(calls[0].length, 2, "kv.set must not receive an options or TTL argument");
});
