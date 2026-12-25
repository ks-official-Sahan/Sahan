import assert from "node:assert/strict";
import { test } from "node:test";

import { createAiService, type AiProvider } from "@sahan-sac/ai-core/providers";

import { strictLast } from "./strict/reserve";

// A visitor's question while the database rests (lib/neon): the runtime is built from saved copies,
// and a provider whose strict limit is counted in the database is asked last.

process.env.GEMINI_API_KEY = "k-gemini";
process.env.GROQ_API_KEY = "k-groq";

function harness(config: unknown, resting: boolean) {
  const reads: string[] = [];
  const copies = new Map<string, unknown>();
  const state = { resting };
  const deps = {
    config: async () => (reads.push("config"), { version: 4, config }),
    credentials: async () => (reads.push("credentials"), []),
    usage: async () => (reads.push("usage"), []),
    models: async () => (reads.push("models"), new Map()),
    // As lib/neon/kept.ts: the database, or the copy while it rests, read once when there is none.
    kept: async <T,>(name: string[], _tags: string[], load: () => Promise<T>): Promise<T> => {
      const key = name.join(":");
      if (!state.resting) return load();
      if (!copies.has(key)) copies.set(key, await load());
      return copies.get(key) as T;
    },
    resting: async () => state.resting,
  };
  return { deps, reads, state };
}

const LIMITED = { limits: { providers: { gemini: { daily: { requests: 1000 } } } } };
const groups = (providers: ReadonlyArray<{ name: string; group?: string }>) => providers.map((provider) => provider.group ?? provider.name);

test("resting with no copy: each read wakes the database once and the visitor still gets providers; with copies, nothing is read", async () => {
  const { loadAiRuntime } = await import("./runtime");
  const h = harness(LIMITED, true);
  const first = await loadAiRuntime("chat", { visitor: true }, h.deps);
  assert.ok(first.providers.length > 0, "never refused for want of a copy");
  assert.equal(first.version, 4);
  for (const read of ["config", "credentials", "usage"]) assert.equal(h.reads.filter((name) => name === read).length, 1, read);

  const before = h.reads.length;
  const second = await loadAiRuntime("chat", { visitor: true }, h.deps);
  assert.equal(h.reads.length, before, "no database read while the copies exist");
  assert.deepEqual(groups(second.providers), groups(first.providers));
});

test("not resting: a visitor's question reads the database as before", async () => {
  const { loadAiRuntime } = await import("./runtime");
  const h = harness(LIMITED, false);
  await loadAiRuntime("chat", { visitor: true }, h.deps);
  await loadAiRuntime("chat", { visitor: true }, h.deps);
  assert.equal(h.reads.filter((name) => name === "config").length, 2);
});

test("a provider with a strict limit is asked last while the database rests, and in its own place otherwise", async () => {
  const { loadAiRuntime } = await import("./runtime");
  const order = groups((await loadAiRuntime("chat", { visitor: true }, harness({}, false).deps)).providers);
  assert.ok(order.length >= 2, "two providers answer chat in this test");
  const [top = "", ...others] = order;
  const config = { limits: { strict: { [top]: { day: { requests: 10 } } } } };

  const awake = await loadAiRuntime("chat", { visitor: true }, harness(config, false).deps);
  assert.deepEqual(groups(awake.providers), order);

  const resting = await loadAiRuntime("chat", { visitor: true }, harness(config, true).deps);
  assert.deepEqual(groups(resting.providers), [...others, top]);
  assert.equal(resting.providers.at(-1)?.strictLimit, true, "still limited: its reservation uses the database");
});

test("strictLast: the engine asks a strict-limited provider only after the others, whatever its place in the chain", async () => {
  const asked: string[] = [];
  const provider = (name: string, priority: number, answers: boolean, strictLimit?: true): AiProvider => ({
    name,
    priority,
    ...(strictLimit ? { strictLimit } : {}),
    generate: async () => (asked.push(name), answers ? { ok: true, text: "hi" } : { ok: false, errorClass: "transport", retryable: true }),
  });
  const reserved: string[] = [];
  const reserve = async (call: { provider: string }) => (reserved.push(call.provider), { ok: true as const, settle: async () => {} });
  const health = () => ({ cooldownUntil: new Map<string, number>(), latencyMs: new Map<string, number>() });
  const chain = (bAnswers: boolean) => strictLast([provider("a", 0, true, true), provider("b", 1, bAnswers), provider("c", 2, true, true)]);
  assert.deepEqual(chain(true).map((each) => each.name), ["b", "a", "c"]);

  const result = await createAiService({ providers: chain(true), reserve, health: health() }).generate({ system: "s", user: "u" });
  assert.equal(result.ok && result.provider, "b");
  assert.deepEqual(reserved, ["b"], "no reservation, so no database, for the strict-limited ones");

  asked.length = 0;
  await createAiService({ providers: chain(false), reserve, health: health() }).generate({ system: "s", user: "u" });
  assert.deepEqual(asked, ["b", "a"], "only strict-limited ones are left: the first is asked");
});
