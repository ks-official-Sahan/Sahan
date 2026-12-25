import { strict as assert } from "node:assert";
import { describe, test } from "node:test";

import { createAiService, runReport, type AiProvider } from "@sahan-sac/ai-core/providers";

import type { AiRequestRowInput, AiUsageTotalInput } from "@/lib/data/ai-activity";

import type { PriceFor } from "./model";
import type { Write } from "@/lib/neon/outbox";

import { holdOr, recordAiRun, recordDeps, type RecordDeps } from "./record";

const PROMPT = { system: "FAKE_SYSTEM_PROMPT_7731", user: "FAKE_USER_PROMPT_7731" };
const ANSWER = "FAKE_ANSWER_TEXT_7731";
const PROVIDER_MESSAGE = "FAKE_PROVIDER_ERROR_MESSAGE_7731";
const NO_PRICE = null;
const noPrice: PriceFor = () => null;

function harness(write: RecordDeps["write"] = async () => undefined) {
  const writes: { requests: AiRequestRowInput[]; totals: AiUsageTotalInput[] }[] = [];
  const pending: Promise<void>[] = [];
  const logged: unknown[] = [];
  const deps: RecordDeps = {
    write: async (requests, totals) => {
      writes.push({ requests, totals });
      await write(requests, totals);
    },
    schedule: (task) => pending.push(task()),
    prices: async () => NO_PRICE,
    now: () => new Date("2026-12-22T10:00:00.000Z"),
    newId: () => "req-fixed",
  };
  return { deps, writes, flush: () => Promise.all(pending), logged };
}

describe("recordAiRun", () => {
  test("a fake prompt, answer and provider message never reach a recorded row", async () => {
    const failing: AiProvider = {
      name: "gemini/model-x",
      group: "gemini",
      model: "model-x",
      generate: async () => {
        throw new Error(PROVIDER_MESSAGE);
      },
    };
    const answering: AiProvider = {
      name: "nvidia/model-y",
      group: "nvidia",
      model: "model-y",
      generate: async () => ({ ok: true, text: ANSWER, usage: { inputTokens: 5, outputTokens: 6 } }),
    };
    const result = await createAiService({ providers: [failing, answering] }).generate(PROMPT);
    const h = harness();
    recordAiRun(runReport("chat", PROMPT, result), h.deps);
    await h.flush();

    const stored = JSON.stringify(h.writes);
    assert.ok(h.writes.length === 1 && h.writes[0]!.requests.length === 2, "two attempts were written");
    for (const secret of [PROMPT.system, PROMPT.user, ANSWER, PROVIDER_MESSAGE]) {
      assert.equal(stored.includes(secret), false, `${secret} must not be stored`);
    }
  });

  test("a failed write is logged by name and never throws into the caller", async () => {
    const h = harness(async () => {
      throw new Error("db down with FAKE_PROVIDER_ERROR_MESSAGE_7731");
    });
    recordAiRun({ purpose: "seo", promptChars: 3, attempts: [{ provider: "p", ok: true, ms: 1 }] }, h.deps);
    await assert.doesNotReject(h.flush());
  });

  test("a run with no attempts writes nothing", async () => {
    const h = harness();
    recordAiRun({ purpose: "chat", promptChars: 3, attempts: [] }, h.deps);
    await h.flush();
    assert.equal(h.writes.length, 0);
  });

  test("the cost is fixed at record time: a later price change never rewrites a stored cost", async () => {
    const answered = { purpose: "chat" as const, promptChars: 1, attempts: [{ provider: "anthropic", group: "anthropic", ok: true, ms: 1, model: "claude-opus-5-6", usage: { inputTokens: 1000, outputTokens: 0 } }] };
    const first = harness();
    recordAiRun(answered, { ...first.deps, prices: async () => () => ({ input: 4, output: 20 }) });
    await first.flush();
    const second = harness();
    recordAiRun(answered, { ...second.deps, prices: async () => () => ({ input: 40, output: 200 }) });
    await second.flush();
    assert.equal(first.writes[0]!.requests[0]!.costMicros, 4_000);
    assert.equal(second.writes[0]!.requests[0]!.costMicros, 40_000);
    // The earlier write was captured once and is unchanged by the later price.
    assert.equal(first.writes[0]!.totals[0]!.costMicros, 4_000);
  });

  test("a known price prices the day's total; a free price of zero is priced at zero, not unknown", async () => {
    const answered = { purpose: "chat" as const, promptChars: 1, attempts: [{ provider: "gemini", group: "gemini", ok: true, ms: 1, model: "gemini-2.5-flash", usage: { inputTokens: 900, outputTokens: 100 } }] };
    const h = harness();
    recordAiRun(answered, { ...h.deps, prices: async () => () => ({ input: 0, output: 0 }) });
    await h.flush();
    assert.equal(h.writes[0]!.requests[0]!.costMicros, 0);
    assert.equal(h.writes[0]!.totals[0]!.unpriced, 0);
  });

  test("an unknown price is recorded as unknown and counted as unpriced, never zero", async () => {
    const answered = { purpose: "chat" as const, promptChars: 1, attempts: [{ provider: "openai", group: "openai", ok: true, ms: 1, model: "gpt-5-mini", usage: { inputTokens: 5, outputTokens: 5 } }] };
    const h = harness();
    recordAiRun(answered, { ...h.deps, prices: async () => () => null });
    await h.flush();
    assert.equal(h.writes[0]!.requests[0]!.costMicros, null);
    assert.equal(h.writes[0]!.totals[0]!.unpriced, 1);
  });

  test("an unreadable configuration leaves every attempt unpriced, and the rows are still written", async () => {
    const answered = { purpose: "chat" as const, promptChars: 1, attempts: [{ provider: "anthropic", group: "anthropic", ok: true, ms: 1, model: "claude-opus-5-6", usage: { inputTokens: 5, outputTokens: 5 } }] };
    const h = harness();
    recordAiRun(answered, { ...h.deps, prices: async () => null });
    await h.flush();
    assert.equal(h.writes.length, 1);
    assert.equal(h.writes[0]!.requests[0]!.costMicros, null);
    assert.equal(h.writes[0]!.totals[0]!.unpriced, 1);
  });

  test("one configuration read per run, and none for a run with no attempts", async () => {
    let reads = 0;
    const counted = {
      prices: async () => {
        reads += 1;
        return noPrice;
      },
    };
    const h = harness();
    recordAiRun({ purpose: "chat", promptChars: 1, attempts: [{ provider: "a", ok: true, ms: 1 }, { provider: "b", ok: false, ms: 1 }] }, { ...h.deps, ...counted });
    await h.flush();
    assert.equal(reads, 1);
    recordAiRun({ purpose: "chat", promptChars: 1, attempts: [] }, { ...h.deps, ...counted });
    await h.flush();
    assert.equal(reads, 1);
  });
  test("provider incidents are recorded after the log write, and a failing incident write never reaches the caller", async () => {
    const seen: string[] = [];
    const h = harness();
    const report = { purpose: "chat" as const, promptChars: 3, attempts: [{ provider: "groq", ok: false, errorClass: "timeout", ms: 1 }] };
    recordAiRun(report, {
      ...h.deps,
      outcomes: async (r) => {
        seen.push(r.attempts[0]!.provider);
        throw new Error("db down");
      },
    });
    await assert.doesNotReject(h.flush());
    assert.deepEqual(seen, ["groq"]);
    assert.equal(h.writes.length, 1, "the request log is still written");
  });

  test("while the database rests the run waits in the queue with the time it was made; with no queue it is saved now", async () => {
    const run = { purpose: "chat" as const, promptChars: 3, attempts: [{ provider: "groq", group: "groq", ok: true, ms: 1 }] };
    const through = async (queue: boolean) => {
      const queued: Write[][] = [];
      let direct = 0;
      const hold = { resting: async () => true, enqueue: async (writes: Write[]) => queue && queued.push(writes) > 0 };
      const h = harness();
      recordAiRun(run, { ...h.deps, write: (requests, totals) => holdOr([["aiActivity", "record", requests, totals]], async () => void (direct += 1), hold) });
      await h.flush();
      return { queued, direct, made: h.deps.now() };
    };

    const held = await through(true);
    assert.equal(held.direct, 0, "the database is not touched");
    assert.equal(held.queued.length, 1);
    const [repo, method, requests] = held.queued[0]![0]! as unknown as [string, string, Array<{ createdAt?: Date }>];
    assert.deepEqual([repo, method], ["aiActivity", "record"]);
    assert.deepEqual(requests.map((row) => row.createdAt), [held.made]);

    const noQueue = await through(false);
    assert.equal(noQueue.direct, 1, "never dropped: the database takes it");
  });

  test("a visitor's run while the database rests: the log and the provider outcomes are queued with their time, and the price comes from the given read", async () => {
    const queued: Write[] = [];
    const pending: Promise<void>[] = [];
    let configReads = 0;
    const deps = recordDeps({ resting: async () => true, enqueue: async (writes) => queued.push(...writes) > 0 }, async () => {
      configReads += 1;
      return { kind: "empty" };
    });
    const before = Date.now();
    recordAiRun({ purpose: "chat", promptChars: 3, attempts: [{ provider: "groq/m", group: "groq", model: "m", ok: true, ms: 1 }] }, { ...deps, schedule: (task) => pending.push(task()) });
    await Promise.all(pending);

    assert.equal(configReads, 1);
    assert.deepEqual(queued.map(([repo, method]) => `${repo}.${String(method)}`), ["aiActivity.record", "aiIncidents.recordOutcome"]);
    const [, , rows] = queued[0]! as unknown as [string, string, Array<{ createdAt?: Date }>];
    const [, , providerId, outcome, at] = queued[1]! as unknown as [string, string, string, unknown, Date];
    assert.deepEqual([providerId, outcome], ["groq", { ok: true }]);
    for (const made of [rows[0]?.createdAt, at]) assert.ok(made instanceof Date && made.getTime() >= before && made.getTime() <= Date.now());
  });
});
