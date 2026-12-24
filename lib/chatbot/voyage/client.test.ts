import assert from "node:assert/strict";
import { test } from "node:test";

import type { AiConfig } from "@sahan-sac/ai-core/config";

import type { VoyageDeps } from "@/lib/ai/voyage";
import type { StrictReserveWindow } from "@/lib/data/ai-strict";

import { embed, tokenBound, VOYAGE_DIMENSIONS, VOYAGE_MODEL, voyageUnavailable } from "./client";

const KEY = "pa-fake-key";
const ALLOWED: AiConfig = { providers: { voyage: { enabled: true } } };
const vector = (value = 0.5) => Array.from({ length: VOYAGE_DIMENSIONS }, () => value);
const item = (index: number, embedding: unknown = vector()) => ({ object: "embedding", index, embedding });
const reply = (body: unknown, status = 200) => async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });

function fake({ key = KEY as string | null, config = ALLOWED as AiConfig | null, granted = true, answer = reply({ data: [item(0)], usage: { total_tokens: 7 } }) as typeof fetch } = {}) {
  const order: string[] = [];
  const reserved: { windows: StrictReserveWindow[]; tokens: number }[] = [];
  const settled: number[] = [];
  const sent: { url: string; init: RequestInit }[] = [];
  const deps: VoyageDeps = {
    access: async () => ({ key, config }),
    strict: {
      reserve: async (providerId, windows, amount) => {
        assert.equal(providerId, "voyage");
        order.push("reserve");
        reserved.push({ windows: [...windows], tokens: amount.tokens });
        return granted;
      },
      settle: async (_id, _windows, delta) => void settled.push(delta),
      counters: async () => [],
      pruneFinished: async () => 0,
    },
    fetch: async (url, init) => {
      order.push("fetch");
      sent.push({ url: String(url), init: init! });
      return answer(url, init);
    },
    now: () => new Date("2026-12-23T10:00:00.000Z"),
  };
  return { deps, order, reserved, settled, sent };
}

const ask = (deps: VoyageDeps, texts = ["one"], type: "query" | "document" = "query") => embed({ texts, type, timeoutMs: 1000 }, deps);

test("no key, no permission or an unreadable configuration: nothing is reserved or sent", async () => {
  for (const [options, reason] of [[{ key: null }, "no_key"], [{ config: {} }, "not_allowed"], [{ config: null }, "unreadable"]] as const) {
    const { deps, order } = fake(options);
    assert.deepEqual(await ask(deps), { ok: false, reason });
    assert.equal(await voyageUnavailable(deps), reason);
    assert.deepEqual(order, []);
  }
  assert.equal(await voyageUnavailable(fake().deps), null);
});

test("the largest possible use is reserved before the request, then corrected to what Voyage counted", async () => {
  const { deps, order, reserved, settled, sent } = fake();
  const result = await ask(deps, ["héllo"]);
  assert.deepEqual(result, { ok: true, vectors: [vector()] });
  assert.deepEqual(order, ["reserve", "fetch"]);
  assert.equal(reserved[0].tokens, tokenBound(["héllo"]));
  assert.ok(reserved[0].tokens >= 6 + 64);
  assert.deepEqual(settled, [7 - reserved[0].tokens]);
  assert.equal(sent[0].url, "https://api.voyageai.com/v1/embeddings");
  assert.equal(sent[0].init.redirect, "error");
  assert.deepEqual(JSON.parse(String(sent[0].init.body)), { input: ["héllo"], model: VOYAGE_MODEL, input_type: "query", output_dimension: VOYAGE_DIMENSIONS });
});

test("the bound grows with every text, not only with its bytes", () => {
  assert.equal(tokenBound(["a", "b"]) - tokenBound(["ab"]), 64);
});

test("a refused or uncounted reservation sends nothing", async () => {
  const refused = fake({ granted: false });
  assert.deepEqual(await ask(refused.deps), { ok: false, reason: "limit_reached" });
  assert.deepEqual(refused.order, ["reserve"]);

  const broken = fake();
  broken.deps.strict.reserve = async () => { throw new Error("database"); };
  assert.deepEqual(await ask(broken.deps), { ok: false, reason: "failed" });
  assert.deepEqual(broken.order, []);
});

test("the Knowledge may use 80% of each limit, a question all of it", async () => {
  const config: AiConfig = { ...ALLOWED, limits: { strict: { voyage: { minute: { requests: 1 }, day: { requests: 10 }, total: { tokens: 1_000_000 }, usedElsewhere: 5 } } } };
  const { deps, reserved } = fake({ config });
  await ask(deps, ["one"], "document");
  await ask(deps, ["one"], "query");
  const limits = (index: number) => reserved[index].windows.map((w) => [w.kind, w.requestLimit, w.tokenLimit, w.offset]);
  assert.deepEqual(limits(0), [["minute", 1, null, 0], ["day", 8, null, 0], ["total", null, 800_000, 5]]);
  assert.deepEqual(limits(1), [["minute", 1, null, 0], ["day", 10, null, 0], ["total", null, 1_000_000, 5]]);

  const unsaved = fake();
  await ask(unsaved.deps, ["one"], "document");
  assert.equal(unsaved.reserved[0].windows[0].tokenLimit, 144_000_000);
});

test("every failure has its reason and keeps the reservation", async () => {
  const thrown = (error: Error) => async () => { throw error; };
  const cases: [typeof fetch, string][] = [
    [reply({ detail: "slow down" }, 429), "rate_limited"],
    [reply({ detail: "bad key" }, 401), "rejected"],
    [reply("oops", 503), "failed"],
    [reply("not json"), "bad_reply"],
    [reply({ data: "none" }), "bad_reply"],
    [thrown(new DOMException("late", "TimeoutError")), "timed_out"],
    [thrown(new TypeError("network")), "failed"],
  ];
  for (const [answer, reason] of cases) {
    const { deps, settled } = fake({ answer });
    assert.deepEqual(await ask(deps), { ok: false, reason });
    assert.deepEqual(settled, []);
  }
});

test("a refused text is told apart from a refused key", async () => {
  for (const status of [400, 413, 422]) assert.deepEqual(await ask(fake({ answer: reply({}, status) }).deps), { ok: false, reason: "rejected", textRefused: true });
  for (const status of [401, 403, 404]) assert.deepEqual(await ask(fake({ answer: reply({}, status) }).deps), { ok: false, reason: "rejected" });
});

test("a partial or mixed-up reply fills only the texts it has a right vector for", async () => {
  const answer = reply({ data: [item(2, vector(0.2)), item(0, vector(0.1)), item(1, [0.1, 0.2]), item(9), item(-1)], usage: { total_tokens: 3 } });
  assert.deepEqual(await ask(fake({ answer }).deps, ["a", "b", "c", "d"]), { ok: true, vectors: [vector(0.1), null, vector(0.2), null] });
  assert.deepEqual(await ask(fake({ answer: reply({ data: [item(0, [1])], usage: { total_tokens: 3 } }) }).deps), { ok: false, reason: "bad_reply" });
});

test("neither the key nor Voyage's message reaches a log", async (t) => {
  const lines: string[] = [];
  for (const method of ["log", "info", "warn", "error"] as const) t.mock.method(console, method, (...args: unknown[]) => void lines.push(JSON.stringify(args)));
  await ask(fake({ answer: reply({ detail: `bad ${KEY}` }, 401) }).deps);
  await ask(fake({ answer: async () => { throw new TypeError(`Bearer ${KEY} is an invalid header value`); } }).deps);
  assert.ok(!lines.join("\n").includes(KEY));
});
