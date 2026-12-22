import assert from "node:assert/strict";
import { test } from "node:test";

import { createAiHealth, createAiService, type AiOutcome, type AiProvider, type AiReserveCall } from "./providers";
import type { ModelPrompt } from "./guard";

// The engine's strict-limit port (ticket #152): reserve before each real attempt, settle on a reported use,
// keep the reservation otherwise, and never count a refusal as a provider failure.

const PROMPT: ModelPrompt = { system: "sys", user: "user" };
const USAGE = { inputTokens: 3, outputTokens: 4 };

function provider(name: string, outcome: AiOutcome, calls: string[] = []): AiProvider {
  return {
    name,
    generate: async () => {
      calls.push(name);
      return outcome;
    },
  };
}

const granted = (settled: unknown[][] = [], seen: AiReserveCall[] = []) => async (call: AiReserveCall) => {
  seen.push(call);
  return { ok: true as const, settle: async (usage: unknown) => void settled.push([call.provider, usage]) };
};

test("a refused reservation sends nothing, moves on, and is not a provider failure", async () => {
  const calls: string[] = [];
  const health = createAiHealth();
  const service = createAiService({
    providers: [provider("voyage", { ok: true, text: "x" }, calls), provider("gemini", { ok: true, text: "answer" }, calls)],
    health,
    reserve: async (call) => (call.provider === "voyage" ? { ok: false } : { ok: true, settle: async () => {} }),
  });
  const result = await service.generate(PROMPT);
  assert.equal(result.provider, "gemini");
  assert.deepEqual(calls, ["gemini"]);
  assert.deepEqual(result.attempts[0], { provider: "voyage", ok: false, errorClass: "limit_reached", ms: result.attempts[0].ms });
  assert.equal(health.cooldownUntil.size, 0);
  assert.equal(health.latencyMs.has("voyage"), false);
});

test("a throwing reservation is a refusal too", async () => {
  const calls: string[] = [];
  const service = createAiService({
    providers: [provider("a", { ok: true, text: "x" }, calls)],
    reserve: async () => {
      throw new Error("database down");
    },
  });
  const result = await service.generate(PROMPT);
  assert.equal(result.ok, false);
  assert.equal(result.errorClass, "limit_reached");
  assert.deepEqual(calls, []);
});

test("a success with a reported use settles the reservation with that use", async () => {
  const settled: unknown[][] = [];
  const service = createAiService({ providers: [provider("a", { ok: true, text: "x", usage: USAGE })], reserve: granted(settled) });
  await service.generate(PROMPT);
  assert.deepEqual(settled, [["a", USAGE]]);
});

test("a success without a reported use keeps the reservation", async () => {
  const settled: unknown[][] = [];
  const service = createAiService({ providers: [provider("a", { ok: true, text: "x" })], reserve: granted(settled) });
  await service.generate(PROMPT);
  assert.deepEqual(settled, []);
});

test("a failed attempt keeps its reservation even when it reported a use", async () => {
  const settled: unknown[][] = [];
  const service = createAiService({ providers: [provider("a", { ok: false, errorClass: "http_500", retryable: true })], reserve: granted(settled) });
  await service.generate(PROMPT);
  assert.deepEqual(settled, []);
});

test("a reply that accept turns down still settles: its use was reported", async () => {
  const settled: unknown[][] = [];
  const service = createAiService({ providers: [provider("a", { ok: true, text: "bad", usage: USAGE })], reserve: granted(settled) });
  await service.generate(PROMPT, { accept: () => "invalid" });
  assert.deepEqual(settled, [["a", USAGE]]);
});

test("a timed-out attempt keeps its reservation", async () => {
  const settled: unknown[][] = [];
  const slow: AiProvider = { name: "slow", generate: () => new Promise(() => {}) };
  const service = createAiService({ providers: [slow], timeoutMs: 300, reserve: granted(settled) });
  const result = await service.generate(PROMPT);
  assert.equal(result.errorClass, "timeout");
  assert.deepEqual(settled, []);
});

test("hedging: each started attempt reserves on its own; the cancelled loser keeps its reservation", async () => {
  const settled: unknown[][] = [];
  const seen: AiReserveCall[] = [];
  const slow: AiProvider = { name: "slow", generate: () => new Promise((resolve) => setTimeout(() => resolve({ ok: true, text: "late", usage: USAGE }), 40)) };
  const service = createAiService({ providers: [slow, provider("fast", { ok: true, text: "fast", usage: USAGE })], hedgeAfterMs: 5, reserve: granted(settled, seen) });
  const result = await service.generate(PROMPT);
  assert.equal(result.provider, "fast");
  assert.deepEqual(seen.map((c) => c.provider), ["slow", "fast"]);
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.deepEqual(settled, [["fast", USAGE]]);
});

test("the reservation call carries the prompt, the caller's cap and the effort", async () => {
  const seen: AiReserveCall[] = [];
  const service = createAiService({ providers: [{ name: "claude", group: "anthropic", model: "m", effort: "high", generate: async () => ({ ok: true, text: "x" }) }], reserve: granted([], seen) });
  await service.generate(PROMPT, { maxTokens: 300, jsonMode: true });
  assert.deepEqual(seen, [{ provider: "claude", group: "anthropic", model: "m", prompt: PROMPT, maxTokens: 300, effort: "high", jsonMode: true }]);
});

test("a settle that throws does not fail the answer", async () => {
  const service = createAiService({
    providers: [provider("a", { ok: true, text: "x", usage: USAGE })],
    reserve: async () => ({ ok: true, settle: async () => Promise.reject(new Error("write failed")) }),
  });
  const result = await service.generate(PROMPT);
  assert.equal(result.ok, true);
});
