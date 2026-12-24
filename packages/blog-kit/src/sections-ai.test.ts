import assert from "node:assert/strict";
import { test } from "node:test";

import type { AiOutcome, AiProvider } from "@sahan-sac/ai-core/providers";
import { DATA_START } from "@sahan-sac/ai-core/guard";

import { buildSectionPrompt, generateSection, sectionHtml, type SectionInput } from "./sections-ai";

const INPUT: SectionInput = {
  brief: "Race conditions",
  instructions: "",
  reference: "",
  tone: "Technical",
  length: "Medium",
  sourcesText: "",
  outline: [
    { heading: "What it is", notes: "Define it" },
    { heading: "How to find one", notes: "" },
  ],
  index: 1,
  textBefore: "and that is a race.",
  earlier: [{ heading: "What it is", summary: "Defines a race." }],
};
const provider = (name: string, outcome: AiOutcome): AiProvider => ({ name, model: `${name}-1`, generate: async () => outcome });
const reply = (value: object): AiOutcome => ({ ok: true, text: JSON.stringify(value) });

test("the prompt holds the whole Outline, the text before and the summaries, all as data", () => {
  const { system, user } = buildSectionPrompt(INPUT);
  for (const part of ["1. What it is", "Define it", "2. How to find one", "and that is a race.", "Defines a race."]) {
    assert.ok(user.includes(part), part);
    assert.ok(!system.includes(part), part);
  }
  assert.match(user, new RegExp(`Its heading:\n${DATA_START}\nHow to find one`));
});

test("a long Outline is not cut", () => {
  const outline = Array.from({ length: 15 }, (_, i) => ({ heading: `Heading ${i}`, notes: "n".repeat(450) }));
  assert.ok(buildSectionPrompt({ ...INPUT, outline, index: 14 }).user.includes("15. Heading 14"));
});

test("a section has its own level-2 heading and no other", () => {
  const html = sectionHtml("How to find one", "## How to find one\n\nLook.\n\n## Tools\n\nUse them.");
  assert.equal(html.match(/<h2/g)?.length, 1);
  assert.ok(html.startsWith("<h2>How to find one</h2>"));
  assert.match(html, /<h3[^>]*>Tools<\/h3>/);
});

test("a heading is escaped", () => {
  assert.ok(sectionHtml("<b>&", "x").startsWith("<h2>&lt;b&gt;&amp;</h2>"));
});

test("the next provider is asked when a reply is not a section, and the Purpose is recorded", async () => {
  const purposes: string[] = [];
  const result = await generateSection(
    INPUT,
    { providers: [provider("one", { ok: true, text: "Sure!" }), provider("two", reply({ summary: "How.", bodyMarkdown: "Look." }))], record: (run) => void purposes.push(run.purpose) },
    { purpose: "blog-queue" }
  );
  assert.equal(result.ok && result.provider, "two");
  assert.equal(result.ok && result.summary, "How.");
  assert.deepEqual(purposes, ["blog-queue"]);
});

test("nobody answering is a failure, not an empty section", async () => {
  const result = await generateSection(INPUT, { providers: [provider("down", { ok: false, errorClass: "quota", retryable: true })] });
  assert.equal(result.ok, false);
});
