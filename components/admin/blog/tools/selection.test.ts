import assert from "node:assert/strict";
import { test } from "node:test";

import { MAX_AROUND_LENGTH } from "@sahan-sac/blog-kit/tools";
import { closeHistory, history, undo } from "@tiptap/pm/history";
import { Fragment, Schema, type Node } from "@tiptap/pm/model";
import { EditorState, TextSelection, type Transaction } from "@tiptap/pm/state";

import { AROUND, around, isCurrent, mapTarget, replaceTarget, selectionTarget, targetParent, type Target } from "./selection";

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { group: "block", content: "inline*" },
    heading: { group: "block", content: "inline*" },
    code: { group: "block", content: "text*", code: true, marks: "" },
    image: { group: "block", atom: true },
    text: { group: "inline" },
  },
  marks: { bold: {}, link: { attrs: { href: {} } } },
});
const p = (...content: (string | Node)[]) => schema.node("paragraph", null, content.map((part) => (typeof part === "string" ? schema.text(part) : part)));
const bold = (text: string) => schema.text(text, [schema.mark("bold")]);

function stateWith(blocks: Node[], from: number, to: number): EditorState {
  const doc = schema.node("doc", null, blocks);
  return EditorState.create({ doc, selection: TextSelection.create(doc, from, to), plugins: [history()] });
}
function target(state: EditorState): Target {
  const found = selectionTarget(state);
  assert.ok(!("problem" in found), "problem" in found ? found.problem : "");
  return found;
}
function undone(state: EditorState): EditorState {
  let next = state;
  undo(state, (tr: Transaction) => (next = state.apply(tr)));
  return next;
}

test("the context length matches the server's limit", () => assert.equal(AROUND, MAX_AROUND_LENGTH));

test("edge spaces stay outside the target", () => {
  const state = stateWith([p("one two three")], 4, 9); // " two "
  const found = target(state);
  assert.equal(state.doc.textBetween(found.from, found.to), "two");
  assert.deepEqual(around(state.doc, found), { before: "one ", after: " three" });
  assert.equal(targetParent(state.doc, found).type.name, "paragraph");
});

test("nothing selected, code and images are refused with a reason", () => {
  assert.ok("problem" in selectionTarget(stateWith([p("one")], 2, 2)));
  assert.ok("problem" in selectionTarget(stateWith([schema.node("code", null, [schema.text("let a")])], 1, 4)));
  assert.ok("problem" in selectionTarget(stateWith([p("one"), schema.node("image"), p("two")], 1, 9)));
});

test("accepting replaces only the target, in one undo step", () => {
  let state = stateWith([p("one two three")], 5, 8);
  state = state.apply(state.tr.insertText("!", 14)); // typed a moment before accepting
  const before = state.doc;
  const tr = replaceTarget(state, target(state), Fragment.from(schema.text("2")));
  assert.ok(tr);
  state = state.apply(tr);
  assert.equal(state.doc.textContent, "one 2 three!");
  state = state.apply(closeHistory(state.tr));
  state = state.apply(state.tr.insertText("?", state.doc.content.size - 1));
  state = undone(state);
  assert.equal(state.doc.textContent, "one 2 three!", "typing after it is another step");
  assert.ok(undone(state).doc.eq(before));
});

test("the blocks around a selection across paragraphs keep their type", () => {
  const heading = schema.node("heading", null, [schema.text("Title here")]);
  const state = stateWith([heading, p("body text")], 7, 17); // "here" to "body"
  const tr = replaceTarget(state, target(state), Fragment.from([schema.node("heading", null, [schema.text("now")]), p("new")]));
  assert.ok(tr);
  assert.ok(tr.doc.eq(schema.node("doc", null, [schema.node("heading", null, [schema.text("Title now")]), p("new text")])));
});

test("formatting that covered the whole selection is kept when the reply dropped it", () => {
  const state = stateWith([p("a ", bold("strong words"), " b")], 3, 9);
  const tr = replaceTarget(state, target(state), Fragment.from(schema.text("bold")));
  assert.ok(tr?.doc.eq(schema.node("doc", null, [p("a ", bold("bold words"), " b")])));
});

test("an edit elsewhere moves the target; an edit inside it makes it stale", () => {
  const state = stateWith([p("one two three")], 5, 8);
  const elsewhere = state.tr.insertText("zero ", 1);
  const moved = mapTarget(target(state), elsewhere.mapping);
  assert.equal(elsewhere.doc.textBetween(moved.from, moved.to), "two");
  assert.ok(isCurrent(elsewhere.doc, moved));

  for (const tr of [
    state.tr.insertText("X", 6),
    state.tr.addMark(5, 8, schema.mark("bold")),
    state.tr.delete(4, 9),
    state.tr.replaceWith(0, state.doc.content.size, p("one two three")),
  ]) {
    const next = state.apply(tr);
    const stale = mapTarget(target(state), tr.mapping);
    assert.equal(replaceTarget(next, stale, Fragment.from(schema.text("2"))) === null, true);
  }
});
