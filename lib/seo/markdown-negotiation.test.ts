import assert from "node:assert/strict";
import { test } from "node:test";

import { markdownPath, prefersMarkdown } from "./markdown-negotiation";

test("prefersMarkdown: agents yes, browsers no", () => {
  assert.equal(prefersMarkdown("text/markdown"), true);
  assert.equal(prefersMarkdown("text/markdown, text/html;q=0.9"), true);
  assert.equal(prefersMarkdown("text/html, text/markdown"), true);
  assert.equal(prefersMarkdown("Text/Markdown; charset=utf-8"), true);
  assert.equal(prefersMarkdown("text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"), false);
  assert.equal(prefersMarkdown("text/html, text/markdown;q=0.5"), false);
  assert.equal(prefersMarkdown("text/markdown;q=0"), false);
  assert.equal(prefersMarkdown("*/*"), false);
  assert.equal(prefersMarkdown(null), false);
});

test("markdownPath: only pages with a twin", () => {
  assert.equal(markdownPath("/"), "/md");
  assert.equal(markdownPath("/updates/my-post"), "/md/updates/my-post");
  assert.equal(markdownPath("/updates/my-post/"), "/md/updates/my-post");
  assert.equal(markdownPath("/updates"), null);
  assert.equal(markdownPath("/updates/a/b"), null);
  assert.equal(markdownPath("/about"), null);
  assert.equal(markdownPath("/preview/updates/x"), null);
});
