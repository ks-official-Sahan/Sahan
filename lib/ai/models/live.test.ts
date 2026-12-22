import assert from "node:assert/strict";
import { test } from "node:test";

import { liveModelList, LIVE_LIST_FAILURE_BACKOFF_MS, LIVE_LIST_TTL_MS, type LiveModelDeps, type StoredModels } from "./live";

const NOW = new Date("2026-12-22T10:00:00Z");
const KEY = "sk-test-FAKE-0123456789abcdef";
const LIST = [{ id: "claude-opus-5-6", label: "Claude Opus 5.6" }];
const OLD = new Date(NOW.getTime() - LIVE_LIST_TTL_MS - 1);

type FetchResult = Awaited<ReturnType<LiveModelDeps["fetch"]>>;

function fakeDeps(stored: StoredModels | null, result: FetchResult = { ok: true, models: LIST }, failureAt: Date | null = null) {
  const calls: string[] = [];
  const writes: Array<{ providerId: string; models: unknown; at: Date }> = [];
  const failures = new Map<string, Date>(failureAt ? [["anthropic", failureAt]] : []);
  const deps: LiveModelDeps = {
    read: async () => stored,
    write: async (providerId, models, at) => {
      writes.push({ providerId, models, at });
    },
    fetch: async (providerId) => {
      calls.push(providerId);
      return result;
    },
    recentFailure: (id) => failures.get(id) ?? null,
    markFailure: (id, at) => {
      failures.set(id, at);
    },
    now: () => NOW,
  };
  return { deps, calls, writes, failures };
}

const request = (over: Partial<{ providerId: string; on: boolean; credential: string | null; addressSet: boolean }> = {}) => ({
  providerId: "anthropic",
  on: true,
  credential: KEY,
  addressSet: false,
  ...over,
});

test("a provider with no list endpoint is never called", async () => {
  const { deps, calls } = fakeDeps(null);
  assert.deepEqual(await liveModelList(request({ providerId: "vertex" }), deps), { models: null, note: "not_checked", checkedAt: null });
  assert.equal(calls.length, 0);
});

test("a saved address means no list is read: no fetch, the built-in list is shown with a note", async () => {
  const { deps, calls, writes } = fakeDeps(null);
  assert.deepEqual(await liveModelList(request({ addressSet: true }), deps), { models: null, note: "address", checkedAt: null });
  assert.equal(calls.length, 0);
  assert.equal(writes.length, 0);
});

test("a fresh stored list is used and the provider is not called", async () => {
  const modelsAt = new Date(NOW.getTime() - LIVE_LIST_TTL_MS + 60_000);
  const { deps, calls } = fakeDeps({ models: LIST, modelsAt });
  assert.deepEqual(await liveModelList(request(), deps), { models: LIST, note: "stored", checkedAt: modelsAt });
  assert.equal(calls.length, 0);
});

test("a stale list is refreshed, stored with the time read, and returned", async () => {
  const { deps, calls, writes } = fakeDeps({ models: [{ id: "old", label: "old" }], modelsAt: OLD });
  assert.deepEqual(await liveModelList(request(), deps), { models: LIST, note: "fresh", checkedAt: NOW });
  assert.deepEqual(calls, ["anthropic"]);
  assert.deepEqual(writes, [{ providerId: "anthropic", models: LIST, at: NOW }]);
});

test("an older stored list is kept on screen when the provider is off, with its date", async () => {
  const { deps, calls } = fakeDeps({ models: LIST, modelsAt: OLD });
  assert.deepEqual(await liveModelList(request({ on: false }), deps), { models: LIST, note: "stale", checkedAt: OLD });
  assert.equal(calls.length, 0);
});

test("an older stored list is kept on screen when the fetch fails, with its date", async () => {
  const { deps } = fakeDeps({ models: LIST, modelsAt: OLD }, { ok: false, error: "timeout" });
  assert.deepEqual(await liveModelList(request(), deps), { models: LIST, note: "stale", checkedAt: OLD });
});

test("a failed read is remembered: a second read soon after does not fetch again", async () => {
  const { deps, calls, failures } = fakeDeps(null, { ok: false, error: "timeout" });
  assert.deepEqual(await liveModelList(request(), deps), { models: null, note: "unavailable", checkedAt: null });
  assert.equal(calls.length, 1);
  assert.equal(failures.get("anthropic")?.getTime(), NOW.getTime());
  const soon = await liveModelList(request(), deps);
  assert.deepEqual(soon, { models: null, note: "unavailable", checkedAt: null });
  assert.equal(calls.length, 1, "no second fetch inside the back-off");
});

test("after the back-off has passed, the provider is tried again", async () => {
  const failedAt = new Date(NOW.getTime() - LIVE_LIST_FAILURE_BACKOFF_MS - 1);
  const { deps, calls } = fakeDeps(null, { ok: true, models: LIST }, failedAt);
  assert.equal((await liveModelList(request(), deps)).note, "fresh");
  assert.equal(calls.length, 1);
});

test("a provider that is off or has no credential is not called", async () => {
  const off = fakeDeps(null);
  assert.deepEqual(await liveModelList(request({ on: false }), off.deps), { models: null, note: "not_checked", checkedAt: null });
  assert.equal(off.calls.length, 0);
  const keyless = fakeDeps(null);
  assert.deepEqual(await liveModelList(request({ credential: null }), keyless.deps), { models: null, note: "not_checked", checkedAt: null });
  assert.equal(keyless.calls.length, 0);
});
