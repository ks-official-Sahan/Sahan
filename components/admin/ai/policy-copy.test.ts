import assert from "node:assert/strict";
import { test } from "node:test";

import { POLICY_CONFIRM } from "./policy-copy";

test("each answer has its own confirmation, and it names the provider", () => {
  for (const answers of Object.values(POLICY_CONFIRM)) {
    const texts = Object.values(answers).map((text) => text("Groq"));
    assert.equal(new Set(texts.map((text) => text.question)).size, 3);
    assert.equal(new Set(texts.map((text) => text.confirm)).size, 3);
    for (const { question } of texts) assert.match(question, /Groq/);
  }
});
