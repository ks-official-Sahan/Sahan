import { strict as assert } from "node:assert";
import { describe, test } from "node:test";

import { createAiService, runReport, type AiProvider } from "@sahan-sac/ai-core/providers";

import type { AiRequestRowInput, AiUsageTotalInput } from "@/lib/data/ai-activity";

import { recordAiRun, type RecordDeps } from "./record";

const PROMPT = { system: "FAKE_SYSTEM_PROMPT_7731", user: "FAKE_USER_PROMPT_7731" };
const ANSWER = "FAKE_ANSWER_TEXT_7731";
const PROVIDER_MESSAGE = "FAKE_PROVIDER_ERROR_MESSAGE_7731";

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
});
