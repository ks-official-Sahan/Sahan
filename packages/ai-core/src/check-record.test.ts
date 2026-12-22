import assert from "node:assert/strict";
import { test } from "node:test";

import { checkChain, checkProvider, type ProviderAdapter } from "./adapters";
import type { AiRunReport, AiOutcome } from "./providers";
import { parseAiEnv } from "./env";

// Fake providers only: no network. The live test's record must be the engine's own report.
const fakeProvider = (name: string, outcome: AiOutcome) => ({
  name,
  group: name,
  model: `${name}-model`,
  generate: async () => outcome,
});
const fakeAdapter = (id: string, outcome: AiOutcome): ProviderAdapter => ({
  id,
  label: id,
  paid: () => false,
  missing: () => [],
  create: () => fakeProvider(id, outcome) as never,
});
const env = parseAiEnv({});

test("a single live test records the engine's report: group, model and usage, not a rebuilt one", async () => {
  const reports: AiRunReport[] = [];
  const outcome: AiOutcome = { ok: true, text: "OK", usage: { inputTokens: 3, outputTokens: 1 } };
  const result = await checkProvider(env, "fake", { adapters: [fakeAdapter("fake", outcome)], record: (r) => reports.push(r) });
  assert.equal(result.ok, true);
  assert.equal(reports.length, 1);
  assert.equal(reports[0].purpose, "chat");
  assert.equal(reports[0].attempts[0].group, "fake");
  assert.equal(reports[0].attempts[0].model, "fake-model");
  assert.deepEqual(reports[0].attempts[0].usage, { inputTokens: 3, outputTokens: 1 });
});

test("a chain live test records every attempt with its group and model", async () => {
  const reports: AiRunReport[] = [];
  const providers = [fakeProvider("first", { ok: false, errorClass: "http_401", retryable: true, status: 401 }), fakeProvider("second", { ok: true, text: "OK" })];
  const result = await checkChain(env, "chat", { providers: providers as never, record: (r) => reports.push(r) });
  assert.equal(result.ok, true);
  assert.deepEqual(
    reports[0].attempts.map((a) => [a.group, a.model, a.ok, a.errorClass]),
    [["first", "first-model", false, "http_401"], ["second", "second-model", true, undefined]],
  );
});
