import assert from "node:assert/strict";
import { test } from "node:test";

import type { Kv } from "@/lib/cache/memory";

import type { ProbeResult } from "./active-url";
import { recordedPageOrigin, recordPageOrigin } from "./page-origin";

const A = "https://a.example";
const B = "https://b.example";
const ORIGINS = [A, B];

function store() {
  const values = new Map<string, unknown>();
  const kv = {
    get: async (key: string) => values.get(key) ?? null,
    set: async (key: string, value: unknown) => {
      values.set(key, value);
      return true;
    },
  } as unknown as Pick<Kv, "get" | "set">;
  return kv;
}

/** Answers with each [active, state] in turn, then repeats the last one. */
function probes(...answers: [string, ProbeResult][]) {
  let calls = 0;
  return async () => {
    const [active, state] = answers[Math.min(calls++, answers.length - 1)];
    return { active, checked: [{ origin: active, state }] };
  };
}

test("the first run records the active origin without a rebuild", async () => {
  const kv = store();
  assert.equal(await recordPageOrigin(kv, ORIGINS, probes([A, "healthy"])), null);
  assert.equal(await recordedPageOrigin(kv, ORIGINS), A);
  assert.equal(await recordPageOrigin(kv, ORIGINS, probes([A, "healthy"])), null, "unchanged");
});

test("a change seen twice is recorded and asks for a rebuild", async () => {
  const kv = store();
  await recordPageOrigin(kv, ORIGINS, probes([A, "healthy"]));
  assert.equal(await recordPageOrigin(kv, ORIGINS, probes([B, "healthy"])), B);
  assert.equal(await recordedPageOrigin(kv, ORIGINS), B);
});

test("one odd probe, or a domain that is not healthy, changes nothing", async () => {
  const kv = store();
  await recordPageOrigin(kv, ORIGINS, probes([A, "healthy"]));
  assert.equal(await recordPageOrigin(kv, ORIGINS, probes([B, "healthy"], [A, "healthy"])), null);
  assert.equal(await recordPageOrigin(kv, ORIGINS, probes([B, "reachable"])), null);
  assert.equal(await recordPageOrigin(kv, ORIGINS, probes([B, "down"])), null);
  assert.equal(await recordedPageOrigin(kv, ORIGINS), A);
});

test("an origin that left the list, or a Redis failure, counts as nothing recorded", async () => {
  const kv = store();
  await kv.set(`site-url:pages:v1 ${B}`, A, { ttlSeconds: 1 });
  assert.equal(await recordedPageOrigin(kv, [B]), null);
  const broken = { get: () => Promise.reject(new Error("down")) } as unknown as Pick<Kv, "get">;
  assert.equal(await recordedPageOrigin(broken, ORIGINS), null);
});
