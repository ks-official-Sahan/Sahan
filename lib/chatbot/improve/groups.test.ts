import assert from "node:assert/strict";
import { test } from "node:test";

import { groupKeyOf, groupQuestions, mayReturn, peopleIn } from "./groups";

const ask = (replyId: string, question: string, sessionId = replyId) => ({ replyId, sessionId, question });

test("the key ignores order, case, plurals and common words", () => {
  assert.equal(groupKeyOf("What are your hourly rates?"), groupKeyOf("hourly RATE for you?"));
  assert.equal(groupKeyOf("what is the [removed]?"), null);
});

test("similar questions share a group and different ones do not", () => {
  const groups = groupQuestions([ask("1", "Do you build mobile apps?"), ask("2", "What is your hourly rate?"), ask("3", "Can you build a mobile app?")], []);
  assert.deepEqual(groups.map((group) => group.asked.map(({ replyId }) => replyId)), [["1", "3"], ["2"]]);
});

test("a question joins the group that already has a draft", () => {
  const known = groupKeyOf("How long does a website take?")!;
  assert.deepEqual(groupQuestions([ask("1", "How long will the website take?")], [known]).map(({ key }) => key), [known]);
});

test("one visitor asking twice counts once", () => {
  assert.equal(peopleIn([ask("1", "a", "s"), ask("2", "b", "s"), ask("3", "c", "t")]), 2);
});

test("a dismissed group returns only well above its old count", () => {
  assert.equal(mayReturn(10, 1), false);
  assert.equal(mayReturn(11, 1), true);
  assert.equal(mayReturn(59, 20), false);
  assert.equal(mayReturn(60, 20), true);
});
