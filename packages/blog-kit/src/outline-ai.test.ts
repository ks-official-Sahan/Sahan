import assert from "node:assert/strict";
import { test } from "node:test";

import type { AiOutcome, AiProvider, AiRunReport } from "@sahan-sac/ai-core/providers";
import { DATA_END, DATA_START, type ModelPrompt } from "@sahan-sac/ai-core/guard";

import { moveSection, OUTLINE_MAX_SECTIONS, type WritingBrief } from "./outline";
import { buildOutlinePrompt, generateOutline, parseOutline } from "./outline-ai";

const BRIEF: WritingBrief = {
  brief: "Post about race conditions",
  instructions: "Aim at juniors",
  reference: "Release note text",
  tone: "Technical",
  length: "Medium",
  sourcesText: "Work: Ceylon Moss",
};
const REPLY = JSON.stringify({
  sections: [
    { heading: "What a race condition is", notes: "Define it with one example" },
    { heading: "How to find one", notes: "" },
  ],
});

function provider(name: string, outcome: AiOutcome, seen: ModelPrompt[] = []): AiProvider {
  return {
    name,
    model: `${name}-model`,
    generate: async (prompt) => {
      seen.push(prompt);
      return outcome;
    },
  };
}

test("generateOutline returns the sections and the model that answered", async () => {
  const result = await generateOutline(BRIEF, { providers: [provider("one", { ok: true, text: REPLY })] });
  assert.deepEqual(result, {
    ok: true,
    sections: [
      { heading: "What a race condition is", notes: "Define it with one example" },
      { heading: "How to find one", notes: "" },
    ],
    provider: "one",
    model: "one-model",
  });
});

test("generateOutline asks the next provider when a reply is not an Outline", async () => {
  const result = await generateOutline(BRIEF, {
    providers: [provider("prose", { ok: true, text: "Here is my plan: first..." }), provider("two", { ok: true, text: REPLY })],
  });
  assert.equal(result.ok && result.provider, "two");
});

test("generateOutline fails with a message for the writer when nobody answers", async () => {
  const result = await generateOutline(BRIEF, { providers: [provider("down", { ok: false, errorClass: "quota", retryable: true })] });
  assert.equal(result.ok, false);
  assert.match(result.ok ? "" : result.error, /No AI provider returned an Outline/);
});

test("generateOutline discards a reply that repeats the data markers", async () => {
  const text = JSON.stringify({ sections: [{ heading: `Hello ${DATA_START}`, notes: "" }] });
  const result = await generateOutline(BRIEF, { providers: [provider("one", { ok: true, text })] });
  assert.match(result.ok ? "" : result.error, /unsafe/);
});

test("generateOutline logs the run under the given Purpose", async () => {
  const runs: AiRunReport[] = [];
  const deps = { providers: [provider("one", { ok: true, text: REPLY })], record: (run: AiRunReport) => void runs.push(run) };
  await generateOutline(BRIEF, deps);
  await generateOutline(BRIEF, deps, { purpose: "blog-queue" });
  assert.deepEqual(runs.map((run) => run.purpose), ["blog-steps", "blog-queue"]);
});

test("the prompt keeps everything the writer or a source supplied inside data markers", () => {
  const prompt = buildOutlinePrompt(BRIEF);
  for (const text of [BRIEF.brief, BRIEF.instructions!, BRIEF.reference!, BRIEF.sourcesText]) {
    assert.ok(!prompt.system.includes(text));
    const at = prompt.user.indexOf(text);
    assert.ok(at > 0, text);
    assert.ok(prompt.user.lastIndexOf(DATA_START, at) > prompt.user.lastIndexOf(DATA_END, at), `${text} is outside the markers`);
  }
});

test("the prompt leaves out the optional parts that are empty", () => {
  const prompt = buildOutlinePrompt({ brief: "b", tone: "Casual", length: "Long", sourcesText: "" });
  assert.doesNotMatch(prompt.user, /Reference material|Extra instructions|Post sources/);
});

test("parseOutline reads a fenced reply, drops sections without a heading and shortens long ones", () => {
  const parsed = parseOutline("```json\n" + JSON.stringify({ sections: [{ heading: "  " }, { heading: "x".repeat(500), notes: "n".repeat(5000) }] }) + "\n```");
  assert.equal(parsed?.length, 1);
  assert.ok(parsed![0]!.heading.length <= 160);
  assert.ok(parsed![0]!.notes.length <= 2000);
});

test("parseOutline keeps at most the allowed number of sections and refuses an empty Outline", () => {
  const many = Array.from({ length: 40 }, (_, i) => ({ heading: `S${i}`, notes: "" }));
  assert.equal(parseOutline(JSON.stringify({ sections: many }))?.length, OUTLINE_MAX_SECTIONS);
  assert.equal(parseOutline(JSON.stringify({ sections: [] })), null);
  assert.equal(parseOutline("{ not json"), null);
});

test("moveSection moves one item and ignores a move past either end", () => {
  assert.deepEqual(moveSection(["a", "b", "c"], 0, 2), ["b", "c", "a"]);
  assert.deepEqual(moveSection(["a", "b", "c"], 2, 0), ["c", "a", "b"]);
  assert.deepEqual(moveSection(["a", "b"], 0, -1), ["a", "b"]);
  assert.deepEqual(moveSection(["a", "b"], 1, 2), ["a", "b"]);
});
