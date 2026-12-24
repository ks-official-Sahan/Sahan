import assert from "node:assert/strict";
import { test } from "node:test";

import type { PostSourceRef } from "@sahan-sac/blog-kit/sources";
import type { WritingSessionRow } from "@/lib/data/writing";
import { SUPER_ROLE } from "@/lib/auth/kit-config";

import { chosenSources } from "./core";
import { writingView } from "./view";

const WORK: PostSourceRef = { kind: "work", id: "w1" };
const LEAD: PostSourceRef = { kind: "lead", id: "secret-lead" };
const writer = { role: "ADMIN" };
const developer = { role: SUPER_ROLE };

test("only a developer sees which private source a post uses", () => {
  const session = { id: "s1", version: 1, sources: [LEAD, WORK], sections: [] } as unknown as WritingSessionRow;
  assert.deepEqual(writingView(session, writer).sources, [{ kind: "private" }, WORK]);
  assert.ok(!JSON.stringify(writingView(session, writer)).includes("secret-lead"));
  assert.deepEqual(writingView(session, developer).sources, [LEAD, WORK]);
});

test("a save by someone else keeps a developer's private source", () => {
  assert.deepEqual(chosenSources([WORK], [LEAD], writer), [LEAD, WORK]);
  assert.deepEqual(chosenSources([], [LEAD, WORK], writer), [LEAD]);
});

test("a developer cannot remove a private source that was used either", () => {
  assert.deepEqual(chosenSources([WORK], [LEAD, WORK], developer), [LEAD, WORK]);
  assert.deepEqual(chosenSources([LEAD, WORK], [LEAD], developer), [LEAD, WORK]);
});

test("only a developer adds a private source", () => {
  assert.deepEqual(chosenSources([LEAD, WORK], [], writer), [WORK]);
  assert.deepEqual(chosenSources([LEAD], [], developer), [LEAD]);
});
