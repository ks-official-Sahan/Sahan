import assert from "node:assert/strict";
import { test } from "node:test";

import { firstUnfinished, headingOf, placeSection, sectionIn, sectionPrint, type PlacedSection } from "./sections";

const A = "<h2>One</h2>\n<p>First.</p>\n";
const B = "<h2>Two</h2>\n<p>Second.</p>\n";
const C = "<h2>Three</h2>\n<p>Third.</p>\n";
const outline = (...written: Array<string | null>): PlacedSection[] => ["a", "b", "c"].map((id, i) => ({ id, writtenAs: written[i] ?? null }));

test("the first text replaces an empty editor", () => {
  for (const empty of ["", "<p></p>", "<p><br></p>"]) assert.equal(placeSection(empty, { sectionId: "a", html: A, sections: outline() }), A);
});

test("a section goes after the nearest earlier one, or before the nearest later one", () => {
  assert.equal(placeSection(A + C, { sectionId: "b", html: B, sections: outline("One", null, "Three") }), A + B + C);
  assert.equal(placeSection(B, { sectionId: "a", html: A, sections: outline(null, "Two") }), A + B);
});

test("edits to other sections and text before the first heading stay", () => {
  const body = `<p>My intro.</p>${A.replace("First.", "First, as I like it.")}`;
  assert.equal(placeSection(body, { sectionId: "b", html: B, sections: outline("One") }), body + B);
});

test("a rewrite replaces only its own section", () => {
  const html = "<h2>One</h2>\n<p>Better.</p>\n";
  assert.equal(placeSection(A + B, { sectionId: "a", html, sections: outline("One", "Two") }), html + B);
});

test("equal headings are matched in order", () => {
  const sections = outline("One", "One");
  const second = A.replace("First.", "Again.");
  assert.equal(sectionIn(A + second, "b", sections), second);
});

test("a section the writer removed or renamed is not found", () => {
  assert.equal(sectionIn(B, "a", outline("One", "Two")), null);
});

test("headings compare as text, with markup and entities", () => {
  assert.equal(headingOf('<h2 id="x">Q &amp; <em>A</em></h2><p>x</p>'), "Q & A");
});

test("a print ignores how the editor writes markup, but not words or images", () => {
  assert.equal(sectionPrint('<h2 id="one">One</h2><p>First.</p>'), sectionPrint("<h2>One</h2><p>First.</p>"));
  assert.notEqual(sectionPrint("<p>First.</p>"), sectionPrint("<p>First!</p>"));
  assert.notEqual(sectionPrint('<img src="/a.png">'), sectionPrint('<img src="/b.png">'));
});

test("the first unfinished section counts a failed one", () => {
  assert.deepEqual(firstUnfinished([{ state: "done" }, { state: "failed" }, { state: "waiting" }]), { state: "failed" });
  assert.equal(firstUnfinished([{ state: "done" }]), undefined);
});
