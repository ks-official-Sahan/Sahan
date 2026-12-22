import assert from "node:assert/strict";
import { test } from "node:test";

import { fetchLiveList, LIVE_LIST_ENDPOINTS, parseLiveList } from "./live-models";

const KEY = "sk-test-FAKE-0123456789abcdef";

function fakeFetch(respond: () => Response | Promise<Response>) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    return respond();
  }) as typeof fetch;
  return { impl, calls };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

test("parseLiveList: data shape keeps valid ids in order, drops bad ones, dedupes", () => {
  const ids = parseLiveList("data", { data: [{ id: "a" }, { id: "a" }, { id: "bad id with spaces" }, { id: "x/y:z" }, { id: "" }, { id: "b" }] });
  assert.deepEqual(ids, ["a", "x/y:z", "b"]);
});

test("parseLiveList: gemini shape strips the models/ prefix", () => {
  assert.deepEqual(parseLiveList("gemini", { models: [{ name: "models/gemini-2.5-flash" }] }), ["gemini-2.5-flash"]);
});

test("parseLiveList: wrong shape is null, not a throw", () => {
  assert.equal(parseLiveList("data", { nope: 1 }), null);
  assert.equal(parseLiveList("data", "text"), null);
  assert.equal(parseLiveList("gemini", { data: [] }), null);
});

test("parseLiveList: caps the count and the id length", () => {
  const many = Array.from({ length: 500 }, (_, i) => ({ id: `m-${i}` }));
  assert.equal(parseLiveList("data", { data: many })!.length, 200);
  const long = "a".repeat(121);
  assert.deepEqual(parseLiveList("data", { data: [{ id: long }, { id: "ok" }] }), ["ok"]);
});

test("fetchLiveList: anthropic sends the key in a header, never in the URL", async () => {
  const { impl, calls } = fakeFetch(() => json({ data: [{ id: "claude-opus-5-6" }] }));
  const result = await fetchLiveList("anthropic", KEY, impl);
  assert.deepEqual(result, { ok: true, ids: ["claude-opus-5-6"] });
  assert.equal(calls.length, 1);
  assert.ok(!calls[0].url.includes(KEY));
  assert.equal((calls[0].init?.headers as Record<string, string>)["x-api-key"], KEY);
  assert.equal(calls[0].init?.redirect, "manual");
});

test("fetchLiveList: gemini key goes in a header, not the query string", async () => {
  const { impl, calls } = fakeFetch(() => json({ models: [{ name: "models/gemini-2.5-flash" }] }));
  assert.deepEqual(await fetchLiveList("gemini", KEY, impl), { ok: true, ids: ["gemini-2.5-flash"] });
  assert.ok(!calls[0].url.includes(KEY));
  assert.equal((calls[0].init?.headers as Record<string, string>)["x-goog-api-key"], KEY);
});

test("fetchLiveList: a provider with no list endpoint is not called", async () => {
  const { impl, calls } = fakeFetch(() => json({}));
  assert.deepEqual(await fetchLiveList("vertex", KEY, impl), { ok: false, error: "unreadable" });
  assert.equal(calls.length, 0);
  assert.equal(LIVE_LIST_ENDPOINTS.vertex, undefined);
});

test("fetchLiveList: an HTTP error is a class, and the key is not in it", async () => {
  const { impl } = fakeFetch(() => new Response(`bad key ${KEY}`, { status: 401 }));
  const result = await fetchLiveList("anthropic", KEY, impl);
  assert.deepEqual(result, { ok: false, error: "http" });
  assert.ok(!JSON.stringify(result).includes(KEY));
});

test("fetchLiveList: a network failure echoing the key is reported as a class only", async () => {
  const { impl } = fakeFetch(() => {
    throw new TypeError(`connect failed ${KEY}`);
  });
  const result = await fetchLiveList("anthropic", KEY, impl);
  assert.deepEqual(result, { ok: false, error: "network" });
  assert.ok(!JSON.stringify(result).includes(KEY));
});

test("fetchLiveList: a timeout is reported as timeout", async () => {
  const { impl } = fakeFetch(() => {
    const error = new Error("slow");
    error.name = "TimeoutError";
    throw error;
  });
  assert.deepEqual(await fetchLiveList("nvidia", KEY, impl), { ok: false, error: "timeout" });
});

test("fetchLiveList: a body over the size limit is refused", async () => {
  const big = JSON.stringify({ data: [{ id: "x".repeat(2000) }] });
  const { impl } = fakeFetch(() => new Response(big, { status: 200 }));
  assert.deepEqual(await fetchLiveList("anthropic", KEY, impl, { timeoutMs: 1000, maxBytes: 512 }), { ok: false, error: "too_large" });
});

test("fetchLiveList: non-JSON and wrong-shape bodies are unreadable", async () => {
  const bad = fakeFetch(() => new Response("<html>", { status: 200 }));
  assert.deepEqual(await fetchLiveList("anthropic", KEY, bad.impl), { ok: false, error: "unreadable" });
  const shape = fakeFetch(() => json({ hello: "world" }));
  assert.deepEqual(await fetchLiveList("anthropic", KEY, shape.impl), { ok: false, error: "unreadable" });
});
