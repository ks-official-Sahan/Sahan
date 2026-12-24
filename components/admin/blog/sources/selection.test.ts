import assert from "node:assert/strict";
import { test } from "node:test";

import type { SourceOption, SourcesPreview } from "@sahan-sac/blog-kit/sources";

import { confirmationOf, filterOptions, NO_SOURCES, previewPending, savedSelection, seenRefs, sentSelection, sourcesBody, withPreview } from "./selection";

const a: SourceOption = { kind: "work", id: "a", label: "Harbour app", detail: "Bookings" };
const b: SourceOption = { kind: "post", id: "b", label: "Caching notes" };
const preview = (over: Partial<SourcesPreview>): SourcesPreview => ({ text: "A", digest: "d", items: [], dropped: [], ...over });

test("nothing may be sent until the preview of the choice has arrived", () => {
  const selection = { chosen: [a], preview: null, dropped: [] };
  assert.equal(previewPending(NO_SOURCES), false);
  assert.equal(previewPending(selection), true);
  assert.equal(previewPending(withPreview(selection, preview({}))), false);
});

test("a dropped item leaves the choice and is named", () => {
  const next = withPreview({ chosen: [a, b], preview: null, dropped: [] }, preview({ dropped: [{ kind: "post", id: "b" }] }));
  assert.deepEqual(next.chosen, [a]);
  assert.deepEqual(next.dropped, ["Caching notes"]);
  assert.deepEqual(sourcesBody(next), { sources: [{ kind: "work", id: "a" }], sourcesDigest: "d" });
});

test("no choice adds nothing to the request", () => {
  assert.deepEqual(sourcesBody(NO_SOURCES), {});
});

test("search matches every word in the name or the short line, within the kind", () => {
  assert.deepEqual(filterOptions([a, b], " book HARB ", ""), [a]);
  assert.deepEqual(filterOptions([a, b], "", "post"), [b]);
  assert.deepEqual(filterOptions([a, b], "caching", "work"), []);
});

test("private text needs a confirmation, and a new preview needs a new one", () => {
  const lead: SourceOption = { kind: "lead", id: "l", label: "New site" };
  const seen = withPreview({ chosen: [a, lead], preview: null, dropped: [], edits: { "lead:l": "Mine", "work:a": "No", "lead:gone": "No" }, confirmed: true }, preview({}));
  assert.equal(previewPending(seen), true);
  assert.equal(confirmationOf(seen), null);
  assert.deepEqual(confirmationOf({ ...seen, confirmed: true }), { digest: "d", edits: [{ kind: "lead", id: "l", text: "Mine" }] });
});

test("saved sources wait for their preview, which names them", () => {
  const saved = savedSelection(seenRefs([{ kind: "private" }, { kind: "work", id: "a" }]));
  assert.equal(previewPending(saved), true);
  const next = withPreview(saved, preview({ items: [{ kind: "work", id: "a", label: "Harbour app", text: "A" }] }));
  assert.deepEqual(next.chosen, [{ kind: "work", id: "a", label: "Harbour app" }]);
});

test("a private source the page left out comes back and has to be confirmed", () => {
  const lead = { kind: "lead", id: "l", label: "A lead", text: "Lead" } as const;
  const next = sentSelection({ chosen: [a], preview: null, dropped: [] }, preview({ items: [lead, { kind: "work", id: "a", label: "Harbour app", text: "A" }] }));
  assert.deepEqual(next.chosen.map(({ id }) => id), ["l", "a"]);
  assert.equal(previewPending(next), true);
  assert.equal(confirmationOf(next), null);
});
