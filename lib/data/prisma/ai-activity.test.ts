import { strict as assert } from "node:assert";
import { test } from "node:test";

import { aiActivityRepo } from "./ai-activity";
import type { DbClient } from "./client";

// The repository must run every statement on the client it is given: the
// recorder hands it a transaction client, so rows and totals commit together.
test("record runs the row insert and the daily upserts on the one client it was given", async () => {
  const calls: string[] = [];
  const client = {
    aiRequest: { createMany: async () => (calls.push("createMany"), { count: 1 }) },
    $executeRaw: async () => (calls.push("executeRaw"), 1),
  } as unknown as DbClient;
  const row = {
    requestId: "r", purpose: "chat", providerId: "anthropic", model: null, effort: null, result: "ok" as const,
    errorClass: null, ms: 1, inputTokens: 1, outputTokens: 1, estimated: false, costMicros: null,
  };
  const total = { day: "2026-12-22", providerId: "anthropic", model: "", purpose: "chat", requests: 1, failures: 0, inputTokens: 1, outputTokens: 1, costMicros: 0, ms: 1, unpriced: 1 };
  await aiActivityRepo(client).record([row], [total]);
  assert.deepEqual(calls, ["createMany", "executeRaw"]);
});
