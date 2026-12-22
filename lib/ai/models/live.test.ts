import assert from "node:assert/strict";
import { test } from "node:test";

import { liveModelList, LIVE_LIST_TTL_MS, type LiveModelDeps } from "./live";

const NOW = new Date("2026-12-22T10:00:00Z");
const KEY = "sk-test-FAKE-0123456789abcdef";

function fakeDeps(stored: { models: string[] | null; modelsAt: Date | null } | null, result: Awaited<ReturnType<LiveModelDeps["fetch"]>> = { ok: true, ids: ["claude-opus-5-6"] }) {
  const calls: string[] = [];
  const writes: Array<{ providerId: string; models: string[]; at: Date }> = [];
  const deps: LiveModelDeps = {
    read: async () => stored,
    write: async (providerId, models, at) => {
      writes.push({ providerId, models, at });
    },
    fetch: async (providerId) => {
      calls.push(providerId);
      return result;
    },
    now: () => NOW,
  };
  return { deps, calls, writes };
}

const request = (over: Partial<{ providerId: string; on: boolean; credential: string | null }> = {}) => ({ providerId: "anthropic", on: true, credential: KEY, ...over });

test("a provider with no list endpoint is never called", async () => {
  const { deps, calls } = fakeDeps(null);
  assert.deepEqual(await liveModelList(request({ providerId: "vertex" }), deps), { live: null, note: "not_checked", checkedAt: null });
  assert.equal(calls.length, 0);
});

test("a fresh stored list is used and the provider is not called", async () => {
  const modelsAt = new Date(NOW.getTime() - LIVE_LIST_TTL_MS + 60_000);
  const { deps, calls } = fakeDeps({ models: ["claude-opus-5-6"], modelsAt });
  assert.deepEqual(await liveModelList(request(), deps), { live: ["claude-opus-5-6"], note: "stored", checkedAt: modelsAt });
  assert.equal(calls.length, 0);
});

test("a stale list is refreshed, stored with the time read, and returned", async () => {
  const { deps, calls, writes } = fakeDeps({ models: ["old"], modelsAt: new Date(NOW.getTime() - LIVE_LIST_TTL_MS - 1) });
  assert.deepEqual(await liveModelList(request(), deps), { live: ["claude-opus-5-6"], note: "fresh", checkedAt: NOW });
  assert.deepEqual(calls, ["anthropic"]);
  assert.deepEqual(writes, [{ providerId: "anthropic", models: ["claude-opus-5-6"], at: NOW }]);
});

test("an off provider is not called, even with a stale list", async () => {
  const { deps, calls } = fakeDeps(null);
  assert.deepEqual(await liveModelList(request({ on: false }), deps), { live: null, note: "not_checked", checkedAt: null });
  assert.equal(calls.length, 0);
});

test("a provider with no credential is not called", async () => {
  const { deps, calls } = fakeDeps(null);
  assert.deepEqual(await liveModelList(request({ credential: null }), deps), { live: null, note: "not_checked", checkedAt: null });
  assert.equal(calls.length, 0);
});

test("a failed fetch is unavailable: no list, nothing stored, no throw", async () => {
  const { deps, writes } = fakeDeps(null, { ok: false, error: "timeout" });
  assert.deepEqual(await liveModelList(request(), deps), { live: null, note: "unavailable", checkedAt: null });
  assert.equal(writes.length, 0);
});
