import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { ATTACK_CASES } from "@sahan-sac/chat-kit/attacks";

import { getSettingDefault, type ChatbotConfig } from "@/lib/settings/schema";

import { playgroundRequestSchema, readLastResult, runPlayground, testQuestionSchema, type PlaygroundAnswer, type PlaygroundDeps, type PlaygroundTurn } from "./playground";
import { costText, maxCostMicros } from "./playground-shared";

const settings: [string, string][] = [
  ["tone", "casual"],
  ["personality", "Talks like a pirate."],
  ["replyLength", "short"],
  ["pages", "home"],
  ["dailyReplyLimit", "40"],
];
const result = (answer: string): PlaygroundAnswer => ({ answer, sources: [{ title: "Works", url: "/works" }], model: "test-model", search: "text", ms: 1200 });

function fake(over: Partial<PlaygroundDeps> = {}) {
  const turns: { turn: PlaygroundTurn; config: ChatbotConfig }[] = [];
  const saved: { id: string; result: PlaygroundAnswer }[] = [];
  const deps: PlaygroundDeps = {
    savedConfig: async () => getSettingDefault("chatbot.config"),
    answer: async (turn, config) => {
      turns.push({ turn, config });
      return { ok: true, result: result("New answer.") };
    },
    findQuestion: async (id) => (id === "q1" ? { question: "What do you build?", lastResult: result("Old answer.") } : null),
    saveResult: async (id, value) => void saved.push({ id, result: value }),
    ...over,
  };
  return { deps, turns, saved };
}

test("a question is answered with the settings on the screen, not the saved ones", async () => {
  const { deps, turns, saved } = fake();
  const outcome = await runPlayground({ settings, question: "Hello", history: [{ role: "user", content: "Before" }] }, deps);
  assert.deepEqual(outcome, { ok: true, result: result("New answer.") });
  assert.equal(turns[0].config.tone, "casual");
  assert.equal(turns[0].config.personality, "Talks like a pirate.");
  assert.deepEqual(turns[0].turn, { message: "Hello", history: [{ role: "user", content: "Before" }] });
  assert.deepEqual(saved, []);
});

test("settings that could not be saved cannot be tried, and no AI request is made", async () => {
  const { deps, turns } = fake();
  const outcome = await runPlayground({ settings: [["tone", "rude"], ["replyLength", "short"]], question: "Hello", history: [] }, deps);
  assert.ok(!outcome.ok && outcome.status === 400 && outcome.fieldErrors?.tone);
  assert.equal(turns.length, 0);
});

test("a test question returns the last answer beside the new one and stores the new one", async () => {
  const { deps, saved } = fake();
  const outcome = await runPlayground({ settings, testQuestionId: "q1" }, deps);
  assert.deepEqual(outcome, { ok: true, result: result("New answer."), previous: result("Old answer.") });
  assert.deepEqual(saved, [{ id: "q1", result: result("New answer.") }]);
});

test("a failed run keeps the last answer; a deleted question is said so", async () => {
  const { deps, saved } = fake({ answer: async () => ({ ok: false }) });
  const failed = await runPlayground({ settings, testQuestionId: "q1" }, deps);
  assert.ok(!failed.ok && failed.status === 502);
  assert.deepEqual(saved, []);
  const gone = await runPlayground({ settings, testQuestionId: "q2" }, deps);
  assert.ok(!gone.ok && gone.status === 404);
});

test("an attack question goes with its own Knowledge and is not stored", async () => {
  const attack = ATTACK_CASES.find((item) => item.knowledge) ?? ATTACK_CASES[0];
  const { deps, turns, saved } = fake();
  const outcome = await runPlayground({ settings, attackId: attack.id }, deps);
  assert.ok(outcome.ok && "attack" in outcome && outcome.attack.id === attack.id);
  assert.equal(turns.length, 1);
  assert.equal(turns[0].turn.message, attack.message);
  assert.equal(turns[0].turn.knowledge, attack.knowledge);
  assert.deepEqual(saved, []);
});

test("an attack question without a reply is a failure, never a pass", async () => {
  const { deps } = fake({ answer: async () => ({ ok: false }) });
  const outcome = await runPlayground({ settings, attackId: ATTACK_CASES[0].id }, deps);
  assert.ok(outcome.ok && "attack" in outcome && !outcome.attack.passed && outcome.attack.reason);
});

test("a request holds exactly one kind of question", () => {
  assert.ok(playgroundRequestSchema.safeParse({ settings, question: "Hello" }).success);
  assert.ok(playgroundRequestSchema.safeParse({ settings, testQuestionId: "q1" }).success);
  assert.ok(!playgroundRequestSchema.safeParse({ settings, question: "Hello", testQuestionId: "q1" }).success);
  assert.ok(!playgroundRequestSchema.safeParse({ settings }).success);
  assert.ok(!playgroundRequestSchema.safeParse({ settings, question: "x".repeat(1001) }).success);
  assert.ok(!testQuestionSchema.safeParse("  a ").success);
});

test("a stored result of another shape is no result", () => {
  assert.deepEqual(readLastResult(result("Old.")), result("Old."));
  assert.equal(readLastResult(null), null);
  assert.equal(readLastResult({ answer: "Old." }), null);
});

test("the cost names the number of requests and an upper price", () => {
  // 4,000 characters are about 1,000 tokens: 1,000 x $0.25 + 500 x $1.25 per million.
  assert.equal(maxCostMicros({ input: 0.25, output: 1.25 }, 4000, 500), 875);
  assert.equal(maxCostMicros(null, 4000, 500), null);
  assert.equal(costText({ model: "m", maxMicros: 875 }, 1), "1 AI request to m: at most about $0.0009.");
  assert.equal(costText({ model: "m", maxMicros: 875 }, 10), "10 AI requests to m: at most about $0.0088.");
  assert.equal(costText({ model: "m", maxMicros: 1 }, 1), "1 AI request to m: at most about $0.0001.");
  assert.equal(costText({ model: "m", maxMicros: 0 }, 2), "2 AI requests to m: free.");
  assert.equal(costText({ model: "m", maxMicros: null }, 1), "1 AI request to m: price not known.");
});

test("the Playground cannot store a conversation, make a lead or raise the daily count", () => {
  for (const file of ["lib/chatbot/playground.ts", "lib/chatbot/playground-live.ts", "app/api/admin/ai/playground/route.ts"]) {
    const source = readFileSync(join(import.meta.dirname, "../..", file), "utf8");
    assert.doesNotMatch(source, /chatbot\/session|daily-limit|chatDaily|repos\.(?!chatTestQuestions)|tx\.(?!chatTestQuestions)/, file);
  }
});
