import assert from "node:assert/strict";
import { test } from "node:test";

import { fetchLiveList, LIVE_LIST_ENDPOINTS, LIVE_LIST_LIMITS, parseLiveList } from "./live-models";

const KEY = "sk-test-FAKE-0123456789abcdef";
const ids = (models: Array<{ id: string }> | null) => models?.map((m) => m.id);

function fakeFetch(respond: () => Response | Promise<Response>) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    return respond();
  }) as typeof fetch;
  return { impl, calls };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

test("parseLiveList: data shape keeps valid ids in order, labels from name, drops bad ids, dedupes", () => {
  const models = parseLiveList("data", { data: [{ id: "a", name: "Alpha" }, { id: "a" }, { id: "bad id with spaces" }, { id: "x/y:z" }, { id: "" }, { id: "b" }] });
  assert.deepEqual(models, [
    { id: "a", label: "Alpha" },
    { id: "x/y:z", label: "x/y:z" },
    { id: "b", label: "b" },
  ]);
});

test("parseLiveList: gemini shape strips the models/ prefix and reads displayName", () => {
  assert.deepEqual(parseLiveList("gemini", { models: [{ name: "models/gemini-2.5-flash", displayName: "Gemini 2.5 Flash" }] }), [
    { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash" },
  ]);
});

test("parseLiveList: wrong shape is null, not a throw", () => {
  assert.equal(parseLiveList("data", { nope: 1 }), null);
  assert.equal(parseLiveList("data", "text"), null);
  assert.equal(parseLiveList("gemini", { data: [] }), null);
});

test("parseLiveList: caps the count, the id length and the label length", () => {
  const many = Array.from({ length: LIVE_LIST_LIMITS.maxModels + 1 }, (_, i) => ({ id: `m-${i}` }));
  assert.equal(parseLiveList("data", { data: many })!.length, LIVE_LIST_LIMITS.maxModels);
  const long = "a".repeat(121);
  assert.deepEqual(ids(parseLiveList("data", { data: [{ id: long }, { id: "ok" }] })), ["ok"]);
  assert.deepEqual(parseLiveList("data", { data: [{ id: "ok", name: "x".repeat(121) }] }), [{ id: "ok", label: "ok" }]);
});

test("every list endpoint is on a provider the catalogue knows and reads its own key variable", () => {
  for (const [provider, endpoint] of Object.entries(LIVE_LIST_ENDPOINTS)) {
    // Claude's second key is ANTHROPIC_API_KEY_2 (ticket #151); every other key is *_API_KEY.
    assert.match(endpoint.keyVar, /_API_KEY(_2)?$/, provider);
    assert.ok(endpoint.url.startsWith("https://"), provider);
  }
  assert.ok(LIVE_LIST_ENDPOINTS.openrouter && LIVE_LIST_ENDPOINTS.groq && LIVE_LIST_ENDPOINTS.openai);
});

test("fetchLiveList: anthropic sends the key in a header, never in the URL", async () => {
  const { impl, calls } = fakeFetch(() => json({ data: [{ id: "claude-opus-5-6", display_name: "Claude Opus 5.6" }] }));
  const result = await fetchLiveList("anthropic", KEY, impl);
  assert.deepEqual(result, { ok: true, models: [{ id: "claude-opus-5-6", label: "claude-opus-5-6" }] });
  assert.ok(!calls[0].url.includes(KEY));
  assert.equal((calls[0].init?.headers as Record<string, string>)["x-api-key"], KEY);
  assert.equal(calls[0].init?.redirect, "manual");
});

test("fetchLiveList: gemini key goes in a header, not the query string", async () => {
  const { impl, calls } = fakeFetch(() => json({ models: [{ name: "models/gemini-2.5-flash" }] }));
  assert.deepEqual(ids((await fetchLiveList("gemini", KEY, impl) as { models: { id: string }[] }).models), ["gemini-2.5-flash"]);
  assert.ok(!calls[0].url.includes(KEY));
  assert.equal((calls[0].init?.headers as Record<string, string>)["x-goog-api-key"], KEY);
});

test("fetchLiveList: a Bearer provider sends the key as a bearer header", async () => {
  const { impl, calls } = fakeFetch(() => json({ data: [{ id: "gpt-5-mini" }] }));
  await fetchLiveList("openai", KEY, impl);
  assert.equal(calls[0].url, "https://api.openai.com/v1/models");
  assert.equal((calls[0].init?.headers as Record<string, string>).authorization, `Bearer ${KEY}`);
});

test("fetchLiveList: a provider with no list endpoint is not called", async () => {
  const { impl, calls } = fakeFetch(() => json({}));
  assert.deepEqual(await fetchLiveList("vertex", KEY, impl), { ok: false, error: "unreadable" });
  assert.equal(calls.length, 0);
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

test("fetchLiveList: a body over the size limit is refused, even when its text reads as a sentinel", async () => {
  const big = JSON.stringify({ data: [{ id: "x".repeat(2000) }] });
  const { impl } = fakeFetch(() => new Response(big, { status: 200 }));
  assert.deepEqual(await fetchLiveList("anthropic", KEY, impl, { timeoutMs: 1000, maxBytes: 512 }), { ok: false, error: "too_large" });
});

test("fetchLiveList: a body of exactly the word too_large is read as text, not as the size error", async () => {
  const { impl } = fakeFetch(() => new Response("too_large", { status: 200 }));
  assert.deepEqual(await fetchLiveList("anthropic", KEY, impl), { ok: false, error: "unreadable" });
});

test("fetchLiveList: a 1 MB list (OpenRouter-sized) fits the cap", async () => {
  const data = Array.from({ length: 489 }, (_, i) => ({ id: `vendor/model-${i}`, name: `Vendor: Model ${i}`, description: "x".repeat(1900) }));
  const body = JSON.stringify({ data });
  assert.ok(body.length > 900_000 && body.length < LIVE_LIST_LIMITS.maxBytes);
  const { impl } = fakeFetch(() => new Response(body, { status: 200 }));
  const result = await fetchLiveList("openrouter", KEY, impl);
  // Every model is kept: a cut list would mark offered models "not offered now".
  assert.equal(result.ok && result.models.length, JSON.parse(body).data.length);
});

test("fetchLiveList: non-JSON and wrong-shape bodies are unreadable", async () => {
  const bad = fakeFetch(() => new Response("<html>", { status: 200 }));
  assert.deepEqual(await fetchLiveList("anthropic", KEY, bad.impl), { ok: false, error: "unreadable" });
  const shape = fakeFetch(() => json({ hello: "world" }));
  assert.deepEqual(await fetchLiveList("anthropic", KEY, shape.impl), { ok: false, error: "unreadable" });
});
