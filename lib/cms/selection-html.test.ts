import assert from "node:assert/strict";
import { test } from "node:test";

import { keepSelectionMarkup } from "./selection-html";

test("formatting and links that were in the selection are kept", () => {
  const selection = '<p>Read <strong>the</strong> <a href="/works/a" title="A" target="_blank">work</a>.</p>';
  assert.equal(keepSelectionMarkup(selection, '<p>See the <b>nice</b> <a href="/works/a">work</a>.</p>'), '<p>See the <strong>nice</strong> <a href="/works/a" title="A">work</a>.</p>');
});

test("a link to an address the selection did not have becomes plain words", () => {
  assert.equal(keepSelectionMarkup('<a href="https://a.example">a</a>', 'an <a href="https://evil.example">offer</a>'), "an offer");
  assert.equal(keepSelectionMarkup("plain", 'an <a href="/contact">offer</a>'), "an offer");
});

test("an address typed as text is removed unless the selection had it", () => {
  assert.equal(keepSelectionMarkup("See https://a.example.", "See https://a.example."), "See https://a.example.");
  assert.equal(keepSelectionMarkup("See this", "See https://evil.example/x now"), "See  now");
});

test("tags the selection did not have are removed and words stay apart", () => {
  assert.equal(keepSelectionMarkup("one", "<p>one</p><p>two</p>"), "one two");
  assert.equal(keepSelectionMarkup("<p>one</p>", "<h2>one</h2><p>two</p>").includes("<h2>"), false);
});

test("scripts, handlers, images and unsafe links never pass, even from the selection", () => {
  const bad = '<p onclick="x()">hi<script>alert(1)</script><img src="x" onerror="y"><a href="javascript:x()">go</a></p>';
  assert.equal(keepSelectionMarkup(bad, bad), "<p>higo</p>");
});
