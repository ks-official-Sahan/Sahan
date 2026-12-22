import assert from "node:assert/strict";
import { test } from "node:test";

import type { AiStrictRepo, StrictReserveWindow } from "../../data/ai-strict";
import { strictReserve } from "./reserve";

// The app's side of the engine port (ticket #152): what is reserved, when nothing is, and refusals.

const NOW = new Date("2026-12-22T10:30:15.000Z");
const PROMPT = { system: "s", user: "u" };

function fakeRepo(granted = true) {
  const calls: Array<{ providerId: string; windows: StrictReserveWindow[]; amount: { requests: number; tokens: number } }> = [];
  const settles: Array<{ providerId: string; delta: number }> = [];
  const repo: AiStrictRepo = {
    reserve: async (providerId, windows, amount) => {
      calls.push({ providerId, windows: [...windows], amount });
      return granted;
    },
    settle: async (providerId, _windows, deltaTokens) => {
      settles.push({ providerId, delta: deltaTokens });
    },
    pruneFinished: async () => 0,
    counters: async () => [],
  };
  return { repo, calls, settles };
}

const config = (strict: unknown) => ({ limits: { strict } }) as never;

test("a provider with no strict limit does no work: no query, granted at once", async () => {
  const { repo, calls } = fakeRepo();
  const reserve = strictReserve({ config: null, repo, now: () => NOW });
  const result = await reserve({ provider: "gemini", prompt: PROMPT, maxTokens: 100 });
  assert.equal(result.ok, true);
  assert.equal(calls.length, 0);
});

test("a saved strict limit reserves the largest possible use in each window with a limit", async () => {
  const { repo, calls, settles } = fakeRepo();
  const reserve = strictReserve({ config: config({ voyage: { minute: { requests: 5 }, total: { tokens: 1000 } }, gemini: { day: { requests: 10 } } }), repo, now: () => NOW });
  const result = await reserve({ provider: "gemini", group: "gemini", prompt: PROMPT, maxTokens: 100 });
  assert.equal(result.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].providerId, "gemini");
  assert.deepEqual(calls[0].amount.requests, 1);
  assert.equal(calls[0].windows[0].kind, "day");
  assert.equal(calls[0].windows[0].requestLimit, 10);
  if (result.ok) await result.settle({ inputTokens: 3, outputTokens: 4 });
  assert.equal(settles.length, 1);
  assert.equal(settles[0].delta, 7 - calls[0].amount.tokens);
});

test("no output cap means no bound: refused without a query", async () => {
  const { repo, calls } = fakeRepo();
  const reserve = strictReserve({ config: config({ gemini: { day: { requests: 10 } } }), repo, now: () => NOW });
  assert.deepEqual(await reserve({ provider: "gemini", prompt: PROMPT }), { ok: false });
  assert.equal(calls.length, 0);
});

test("a refused window refuses the attempt", async () => {
  const { repo } = fakeRepo(false);
  const reserve = strictReserve({ config: config({ gemini: { day: { requests: 10 } } }), repo, now: () => NOW });
  assert.deepEqual(await reserve({ provider: "gemini", prompt: PROMPT, maxTokens: 100 }), { ok: false });
});

test("Voyage with nothing saved still reserves against its default total", async () => {
  const { repo, calls } = fakeRepo();
  const reserve = strictReserve({ config: null, repo, now: () => NOW });
  await reserve({ provider: "voyage", prompt: PROMPT, maxTokens: 0 });
  assert.equal(calls[0].windows[0].kind, "total");
  assert.equal(calls[0].windows[0].tokenLimit, 180_000_000);
});
