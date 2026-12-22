import assert from "node:assert/strict";
import { test } from "node:test";

import { createAiHealth, createAiService, type AiOutcome, type AiProvider } from "./providers";

const ok = (text = "ok"): AiOutcome => ({ ok: true, text });
const fail = (status: number): AiOutcome => ({ ok: false, errorClass: `http_${status}`, retryable: true, status });

function fake(name: string, outcome: () => Promise<AiOutcome> | AiOutcome, extra: Partial<AiProvider> = {}): AiProvider & { calls: number } {
  const provider = {
    name,
    calls: 0,
    generate: async () => {
      provider.calls++;
      return outcome();
    },
    ...extra,
  };
  return provider;
}

const silent = { warn: () => undefined };
const prompt = { system: "s", user: "u" };

test("a 401 skips the rest of that group in this request, and the group cools", async () => {
  const health = createAiHealth();
  const a1 = fake("a/m1", () => fail(401), { group: "a", model: "m1" });
  const a2 = fake("a/m2", () => ok(), { group: "a", model: "m2" });
  const b = fake("b", () => ok("from b"), { group: "b" });
  const result = await createAiService({ providers: [a1, a2, b], health, logger: silent }).generate(prompt);
  assert.equal(result.provider, "b");
  assert.equal(a2.calls, 0);

  const again = fake("a/m2", () => ok(), { group: "a", model: "m2" });
  const next = await createAiService({ providers: [again, b], health, logger: silent }).generate(prompt);
  assert.equal(next.provider, "b");
  assert.equal(again.calls, 0, "the cooled group is not tried on the next request either");
});

test("a 429 affects one model only: the group's other model still answers", async () => {
  const health = createAiHealth();
  const a1 = fake("a/m1", () => fail(429), { group: "a", model: "m1" });
  const a2 = fake("a/m2", () => ok("second model"), { group: "a", model: "m2" });
  const result = await createAiService({ providers: [a1, a2], health, logger: silent }).generate(prompt);
  assert.equal(result.provider, "a/m2");
});

test("a saved order is kept even when a later entry is faster", async () => {
  const health = createAiHealth();
  health.latencyMs.set("slow", 900);
  health.latencyMs.set("fast", 5);
  const slow = fake("slow", () => ok(), { priority: 0 });
  const quick = fake("fast", () => ok(), { priority: 1 });
  const result = await createAiService({ providers: [quick, slow], health, logger: silent }).generate(prompt);
  assert.equal(result.provider, "slow");
});

test("a cooling entry of a saved order drops behind the healthy ones", async () => {
  const health = createAiHealth();
  health.cooldownUntil.set("first", Date.now() + 60_000);
  const first = fake("first", () => ok("first"), { priority: 0 });
  const second = fake("second", () => ok("second"), { priority: 1 });
  const result = await createAiService({ providers: [first, second], health, logger: silent }).generate(prompt);
  assert.equal(result.provider, "second");
});

test("hedging never starts a paid entry of a saved chain while a free one is still running", async () => {
  const health = createAiHealth();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const free = fake("free", async () => {
    await gate;
    return ok("free");
  }, { priority: 0, savedChain: true });
  const paid = fake("paid", () => ok("paid"), { priority: 1, lastResort: true, savedChain: true });
  const pending = createAiService({ providers: [free, paid], health, hedgeAfterMs: 5, logger: silent }).generate(prompt);
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(paid.calls, 0);
  release();
  assert.equal((await pending).provider, "free");
});

test("a saved chain's paid entry starts once the free one running has failed", async () => {
  const health = createAiHealth();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const free = fake("free", async () => {
    await gate;
    return fail(500);
  }, { priority: 0, savedChain: true });
  const paid = fake("paid", () => ok("paid"), { priority: 1, lastResort: true, savedChain: true });
  const pending = createAiService({ providers: [free, paid], health, hedgeAfterMs: 5, logger: silent }).generate(prompt);
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(paid.calls, 0, "still waiting on the free entry");
  release();
  const result = await pending;
  assert.equal(paid.calls, 1);
  assert.equal(result.provider, "paid");
});
