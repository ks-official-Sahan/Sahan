import assert from "node:assert/strict";
import { test } from "node:test";

import { firstDraft, saveWritingSchema } from "./schema";

test("a first draft keeps what was typed", () => {
  const draft = firstDraft({ title: "My title", slug: "my-slug", content: "<p>Hi</p>", topic: "Web", tags: ["a"] }, "A brief");
  assert.ok(draft.success);
  assert.deepEqual([draft.data.title, draft.data.slug, draft.data.content, draft.data.topic, draft.data.tags], ["My title", "my-slug", "<p>Hi</p>", "Web", ["a"]]);
});

test("a first draft with nothing typed takes its title and slug from the brief's first line", () => {
  const draft = firstDraft({ title: "", slug: "", content: "", topic: "" }, "Debugging race conditions\nfor juniors");
  assert.ok(draft.success);
  assert.deepEqual([draft.data.title, draft.data.slug, draft.data.content], ["Debugging race conditions", "debugging-race-conditions", ""]);
});

test("a brief without Latin letters still gives a valid slug", () => {
  const draft = firstDraft({}, "සිංහල");
  assert.ok(draft.success);
  assert.equal(draft.data.slug, "post");
});

test("an Outline save refuses a section without a heading", () => {
  const settings = { brief: "b", tone: "Casual", length: "Medium", sources: [] };
  const save = (heading: string) => saveWritingSchema.safeParse({ sessionId: "s", version: 1, settings, sections: [{ heading, notes: "" }] }).success;
  assert.equal(save("Intro"), true);
  assert.equal(save("   "), false);
});
