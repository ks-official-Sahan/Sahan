import { closeHistory } from "@tiptap/pm/history";
import { Slice, type Fragment, type Mark, type Node } from "@tiptap/pm/model";
import { TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import type { Mapping } from "@tiptap/pm/transform";

// The selected passage an AI tool works on: where it is, and exactly what was
// there when the request was sent. No DOM here, so node:test can run it.

export interface Target {
  from: number;
  to: number;
  slice: Slice;
}

/** Matches MAX_AROUND_LENGTH in blog-kit/tools, which is server-only (the test compares them). */
export const AROUND = 500;

/** The selection as a target, or why it cannot be one. */
export function selectionTarget(state: EditorState): Target | { problem: string } {
  let { from, to } = state.selection;
  // Edge spaces and empty edges stay outside: a reply comes back trimmed, and would glue words together.
  while (from < to && !state.doc.textBetween(from, from + 1).trim()) from += 1;
  while (from < to && !state.doc.textBetween(to - 1, to).trim()) to -= 1;
  if (from === to) return { problem: "Select some text in the post first, then choose a tool." };
  let text = true;
  // Images, tables and other kept blocks cannot come back from a text reply, and code must not be reworded.
  state.doc.nodesBetween(from, to, (node) => {
    if (node.type.spec.code || (node.isLeaf && !node.isText && node.type.name !== "hardBreak")) text = false;
  });
  if (!text) return { problem: "Select text only: images, tables, callouts, dividers and code blocks cannot be changed by these tools." };
  return { from, to, slice: state.doc.slice(from, to) };
}

/** Plain text on each side of the target. */
export function around(doc: Node, target: Target): { before: string; after: string } {
  return {
    before: doc.textBetween(Math.max(0, target.from - AROUND), target.from, "\n").slice(-AROUND),
    after: doc.textBetween(target.to, Math.min(doc.content.size, target.to + AROUND), "\n").slice(0, AROUND),
  };
}

/** Follows the target through an edit. Text typed at its edges stays outside it. */
export function mapTarget(target: Target, mapping: Mapping): Target {
  return { ...target, from: mapping.map(target.from, 1), to: mapping.map(target.to, -1) };
}

/** False once the passage itself was edited, reformatted or replaced. */
export function isCurrent(doc: Node, target: Target): boolean {
  return target.from < target.to && target.to <= doc.content.size && doc.slice(target.from, target.to).eq(target.slice);
}

/** The node the target's content sits in: a reply is parsed as this node's content. */
export function targetParent(doc: Node, target: Target): Node {
  const $from = doc.resolve(target.from);
  return $from.node($from.sharedDepth(target.to));
}

/** Marks on every word of the slice: the selection sat inside that bold run or link. */
function sharedMarks(slice: Slice): Mark[] {
  let shared: Mark[] | null = null;
  slice.content.descendants((node) => {
    if (node.isText) shared = shared ? shared.filter((mark) => mark.isInSet(node.marks)) : [...node.marks];
  });
  return shared ?? [];
}

/** One transaction (so one undo) that puts `content` where the target is, or null when the target changed. */
export function replaceTarget(state: EditorState, target: Target, content: Fragment): Transaction | null {
  if (!isCurrent(state.doc, target)) return null;
  const open = Slice.maxOpen(content);
  const slice = new Slice(content, Math.min(target.slice.openStart, open.openStart), Math.min(target.slice.openEnd, open.openEnd));
  const tr = state.tr.replace(target.from, target.to, slice);
  const end = tr.mapping.map(target.to);
  for (const mark of sharedMarks(target.slice)) tr.addMark(target.from, end, mark);
  tr.setSelection(TextSelection.between(tr.doc.resolve(target.from), tr.doc.resolve(end)));
  // Typing just before Accept stays its own undo step.
  return closeHistory(tr).scrollIntoView();
}
