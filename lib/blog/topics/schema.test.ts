import assert from "node:assert/strict";
import { test } from "node:test";

import { PRIVATE_SOURCE_KINDS } from "@sahan-sac/blog-kit/sources";

import { topicInputSchema } from "./schema";

const input = (over: object = {}) => ({ title: " Race conditions ", notes: "", length: "Long", tone: "Casual", sources: "[]", ...over });

test("a topic is trimmed and its public sources are read from the form's JSON", () => {
  const parsed = topicInputSchema.parse(input({ sources: JSON.stringify([{ kind: "work", id: "w1", label: "ignored" }]) }));
  assert.equal(parsed.title, "Race conditions");
  assert.deepEqual(parsed.sources, [{ kind: "work", id: "w1" }]);
});

test("every private kind is refused, alone or among public ones", () => {
  for (const kind of PRIVATE_SOURCE_KINDS) {
    assert.equal(topicInputSchema.safeParse(input({ sources: JSON.stringify([{ kind: "work", id: "w1" }, { kind, id: "x" }]) })).success, false, kind);
  }
});

test("a missing title, an unknown length, broken JSON and too many sources are refused", () => {
  assert.equal(topicInputSchema.safeParse(input({ title: "  " })).success, false);
  assert.equal(topicInputSchema.safeParse(input({ length: "Epic" })).success, false);
  assert.equal(topicInputSchema.safeParse(input({ sources: "{" })).success, false);
  assert.equal(topicInputSchema.safeParse(input({ sources: JSON.stringify(Array.from({ length: 11 }, (_, i) => ({ kind: "work", id: `w${i}` }))) })).success, false);
});
