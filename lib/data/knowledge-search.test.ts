import assert from "node:assert/strict";
import { test } from "node:test";

import type { KnowledgePartRow } from "./knowledge";
import { searchParts } from "./knowledge-search";

const part = (id: string, title: string, text: string): KnowledgePartRow => ({
  id,
  kind: "page",
  refId: id,
  part: 0,
  title,
  text,
  url: null,
  core: false,
  blockedReason: null,
  updatedAt: new Date("2026-12-01T00:00:00.000Z"),
});

const PARTS = [
  part("a", "About the owner", "A developer who likes long walks and also offers pricing advice now and then."),
  part("b", "Pricing", "What a project costs depends on its size."),
  part("c", "Contact", "Write an email or use the form."),
  part("d", "Projects", "A list of finished work for clients."),
];

const ids = (text: string, limit = 10, parts = PARTS) => searchParts(parts, text, limit).map(({ id }) => id);

test("a part with the word in its title comes before one that only mentions it", () => {
  assert.deepEqual(ids("pricing"), ["b", "a"]);
});

test("nothing matches: an empty answer, also for a question of stop words only", () => {
  assert.deepEqual(ids("kubernetes"), []);
  assert.deepEqual(ids("what is it that you do"), []);
  assert.deepEqual(ids(""), []);
  assert.deepEqual(searchParts([], "pricing", 5), []);
});

test("the limit holds, and the best stay", () => {
  const many = Array.from({ length: 30 }, (_, index) => part(`p${String(index).padStart(2, "0")}`, "Note", "pricing"));
  const found = searchParts([...many, part("z", "Pricing", "")], "pricing", 5);
  assert.equal(found.length, 5);
  assert.equal(found[0].id, "z");
  assert.deepEqual(ids("pricing", 0), []);
});

test("any word may match, and a part with more of them ranks higher", () => {
  assert.deepEqual(ids("contact form pricing").slice(0, 2).sort(), ["b", "c"]);
  assert.equal(ids("email form")[0], "c");
  assert.deepEqual(ids("email pricing kubernetes").sort(), ["a", "b", "c"]);
});

test("a word matches its other forms", () => {
  assert.deepEqual(ids("project"), ["d", "b"]);
  assert.deepEqual(ids("prices"), ["b", "a"]);
  assert.deepEqual(ids("finishing"), ["d"]);
});

test("a rare word counts more than one that is in every part", () => {
  const parts = [part("a", "One", "site site site"), part("b", "Two", "site"), part("c", "Three", "site and invoices")];
  assert.equal(ids("site invoices", 10, parts)[0], "c");
});

test("equal ranks come back in a fixed order, with the row's fields and a rank", () => {
  const parts = [part("y", "Same", "word"), part("x", "Same", "word")];
  const found = searchParts(parts, "word", 10);
  assert.deepEqual(found.map(({ id }) => id), ["x", "y"]);
  assert.ok(found[0].rank > 0);
  assert.equal(found[0].vectorModel, null);
  assert.equal(found[0].title, "Same");
});
