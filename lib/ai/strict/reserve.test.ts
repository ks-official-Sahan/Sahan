import assert from "node:assert/strict";
import { test } from "node:test";

import type { AiStrictRepo, StrictReserveWindow } from "../../data/ai-strict";
import { markStrict, strictReserve } from "./reserve";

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

// Images, scheduling and the enforcement flag (ticket #152).
test("an image with a token limit in any window is refused: its size in tokens is unknown", async () => {
  const { repo, calls } = fakeRepo();
  const reserve = strictReserve({ config: config({ nvidia: { day: { requests: 10, tokens: 5 } } }), repo, now: () => NOW });
  assert.deepEqual(await reserve({ provider: "nvidia", prompt: PROMPT, image: true }), { ok: false });
  assert.equal(calls.length, 0);
});

test("an image with request limits only reserves one request and no tokens", async () => {
  const { repo, calls } = fakeRepo();
  const reserve = strictReserve({ config: config({ nvidia: { day: { requests: 10 } } }), repo, now: () => NOW });
  assert.equal((await reserve({ provider: "nvidia", prompt: PROMPT, image: true })).ok, true);
  assert.deepEqual(calls[0].amount, { requests: 1, tokens: 0 });
});

test("settle is scheduled after the answer, and a failed correction never throws to the answer", async () => {
  const { repo, settles } = fakeRepo();
  const tasks: Array<() => Promise<unknown>> = [];
  const reserve = strictReserve({
    config: config({ gemini: { day: { requests: 10 } } }),
    repo: { ...repo, settle: async () => Promise.reject(new Error("write failed")) },
    now: () => NOW,
    schedule: (task) => {
      tasks.push(task);
    },
  });
  const result = await reserve({ provider: "gemini", prompt: PROMPT, maxTokens: 100 });
  assert.equal(result.ok, true);
  assert.equal(settles.length, 0);
  assert.equal(tasks.length, 0);
  if (result.ok) await result.settle({ inputTokens: 1, outputTokens: 1 });
  assert.equal(tasks.length, 1);
  await assert.doesNotReject(tasks[0]());
});

test("markStrict flags only the providers with a strict limit in the resolved configuration", () => {
  const providers = [{ name: "Gemini", group: "gemini", generate: async () => ({ ok: true as const, text: "" }) }, { name: "Groq", group: "groq", generate: async () => ({ ok: true as const, text: "" }) }];
  const marked = markStrict(providers, config({ gemini: { day: { requests: 10 } } }));
  assert.equal(marked[0].strictLimit, true);
  assert.equal(marked[1].strictLimit, undefined);
  assert.equal(marked[0].name, "Gemini");
});

test("a settle that is never run (the request ended first) keeps the reservation and throws nothing", async () => {
  const { repo, settles } = fakeRepo();
  const reserve = strictReserve({ config: config({ gemini: { day: { requests: 10 } } }), repo, now: () => NOW, schedule: () => undefined });
  const result = await reserve({ provider: "gemini", prompt: PROMPT, maxTokens: 100 });
  if (result.ok) await assert.doesNotReject(result.settle({ inputTokens: 1, outputTokens: 1 }));
  assert.equal(settles.length, 0);
});

// Cloudflare's daily neurons (ticket #193).
test("Cloudflare with nothing saved reserves neurons in their own counter, and corrects them from the reported use", async () => {
  const { repo, calls, settles } = fakeRepo();
  const reserve = strictReserve({ config: null, repo, now: () => NOW });
  const result = await reserve({ provider: "cloudflare", model: "@cf/openai/gpt-oss-120b", prompt: PROMPT, maxTokens: 10_000 });
  assert.equal(calls[0].windows.length, 1);
  const [window] = calls[0].windows;
  assert.equal(window.kind, "day");
  assert.equal(window.tokenLimit, 9_500);
  // 130 bytes in and 10,000 tokens out.
  assert.deepEqual(window.other, { counterId: "cloudflare:neurons", amount: Math.ceil((130 * 31_818 + 10_000 * 68_182) / 1_000_000) });
  if (result.ok) await result.settle({ inputTokens: 100, outputTokens: 1_000 });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(settles.find((each) => each.providerId === "cloudflare:neurons"), { providerId: "cloudflare:neurons", delta: Math.ceil((100 * 31_818 + 1_000 * 68_182) / 1_000_000) - window.other!.amount });
});

test("Cloudflare: a refused or unreachable counter means the request is not sent", async () => {
  const call = { provider: "cloudflare", model: "@cf/openai/gpt-oss-20b", prompt: PROMPT, maxTokens: 100 };
  assert.deepEqual(await strictReserve({ config: null, repo: fakeRepo(false).repo, now: () => NOW })(call), { ok: false });
  const down = { ...fakeRepo().repo, reserve: async () => Promise.reject(new Error("no database")) };
  await assert.rejects(strictReserve({ config: null, repo: down, now: () => NOW })(call));
});
