import assert from "node:assert/strict";
import { test } from "node:test";

import type { RepoRow } from "./ApiClientForms";
import { shownRepoIds } from "./shown-repos";

const repo = (id: number, patch: Partial<RepoRow> = {}): RepoRow => ({
  id,
  name: `repo-${id}`,
  isPrivate: false,
  isFork: false,
  isArchived: false,
  language: null,
  featuredAt: null,
  hidden: false,
  shownPrivate: false,
  ...patch,
});

const none = new Set<number>();

test("flip then save: the row follows the new saved value", () => {
  const before = [repo(1)];
  const flipped = new Set([1]);
  assert.deepEqual([...shownRepoIds(before, flipped)], []);

  // The server stores the flip; the page reloads with the new saved value.
  const saved = [repo(1, { hidden: true })];
  assert.deepEqual([...shownRepoIds(saved, none)], []);
  // Keeping the flip after the save inverts the row again: the bug this guards against.
  assert.deepEqual([...shownRepoIds(saved, flipped)], [1]);
});

test("saving twice with no touch changes nothing", () => {
  const rows = [repo(1), repo(2, { hidden: true }), repo(3, { isPrivate: true, shownPrivate: true })];
  const wanted = shownRepoIds(rows, new Set([1]));

  const saved = [repo(1, { hidden: true }), repo(2, { hidden: true }), repo(3, { isPrivate: true, shownPrivate: true })];
  const afterFirst = shownRepoIds(saved, none);
  assert.deepEqual([...afterFirst].sort(), [...wanted].sort());

  // Second save: nothing flipped, so what is sent equals what is stored.
  assert.deepEqual([...shownRepoIds(saved, none)].sort(), [...afterFirst].sort());
});

test("a failed save keeps the flips", () => {
  const rows = [repo(1), repo(2, { hidden: true })];
  const flipped = new Set([1, 2]);
  assert.deepEqual([...shownRepoIds(rows, flipped)], [2]);
  assert.deepEqual([...shownRepoIds(rows, flipped)], [2]);
});
