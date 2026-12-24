import assert from "node:assert/strict";
import { test } from "node:test";

import { knowledgeFilter, knowledgeHref, originalOf, parseKnowledgeListParams } from "./list-params";
import { matchesTraining, parseTrainingFilter, trainingIds, trainingStatuses } from "./tags";

const statuses = trainingStatuses([
  { refId: "a", blockedReason: null },
  { refId: "b", blockedReason: null },
  { refId: "b", blockedReason: "secret" },
  { refId: "b", blockedReason: null },
]);

test("one blocked part makes the whole item blocked", () => {
  assert.deepEqual(statuses, { a: "used", b: "blocked" });
});

test("the filter means the same in memory and in the database", () => {
  assert.equal(trainingIds(statuses, undefined), undefined);
  assert.deepEqual(trainingIds(statuses, "used"), { in: ["a"] });
  assert.deepEqual(trainingIds(statuses, "blocked"), { in: ["b"] });
  assert.deepEqual(trainingIds(statuses, "unused"), { notIn: ["a", "b"] });
  const shown = (filter: Parameters<typeof matchesTraining>[2]) => ["a", "b", "c"].filter((id) => matchesTraining(statuses, id, filter));
  assert.deepEqual([shown(undefined), shown("used"), shown("blocked"), shown("unused")], [["a", "b", "c"], ["a"], ["b"], ["c"]]);
  assert.equal(parseTrainingFilter("everything"), undefined);
});

test("the Knowledge page's URL falls back to defaults and round-trips", () => {
  assert.deepEqual(parseKnowledgeListParams({ kind: "lead", state: "x", page: "-4" }), { kind: undefined, state: undefined, q: "", page: 1 });
  const params = { kind: "work", state: "blocked", q: "a & b", page: 3 } as const;
  assert.deepEqual(parseKnowledgeListParams(Object.fromEntries(new URL(knowledgeHref(params), "https://x.test").searchParams)), params);
  assert.deepEqual(knowledgeFilter(params), { kind: "work", blocked: true, query: "a & b", limit: 25, offset: 50 });
  assert.equal(knowledgeFilter({ q: "", page: 1 }).blocked, undefined);
});

test("each part links to where its original is edited", () => {
  const groups = new Map([["s1", "g1"]]);
  assert.equal(originalOf({ kind: "service", refId: "s1" }, groups)?.href, "/admin/works/services/g1");
  assert.equal(originalOf({ kind: "service", refId: "summary" }, groups)?.href, "/admin/works/services");
  assert.equal(originalOf({ kind: "post", refId: "p1" }, groups)?.href, "/admin/blog/p1");
  assert.equal(originalOf({ kind: "owner", refId: "site" }, groups), null);
});
