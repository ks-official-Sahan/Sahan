import assert from "node:assert/strict";
import { test } from "node:test";

import { extractChartSpec, stripTags } from "./chart";
import { slugify } from "./slug";
import { bodyImages } from "./suggestion-html";

/** Runs in well under a second when linear; the old patterns needed seconds to minutes. */
function quick(run: () => unknown) {
  const started = performance.now();
  run();
  assert.ok(performance.now() - started < 1000);
}

test("stripTags removes whole tags and keeps an unclosed one as text", () => {
  assert.equal(stripTags('<p class="a">One <b>two</b></p>'), "One two");
  assert.equal(stripTags("a < b"), "a < b");
  assert.equal(stripTags("<<b>script>x"), "script>x");
});

test("repeated characters do not stall the HTML and slug helpers", () => {
  quick(() => stripTags("<".repeat(100_000)));
  quick(() => bodyImages("<".repeat(100_000)));
  quick(() => slugify("-".repeat(100_000) + "a"));
  quick(() => extractChartSpec(`<figure data-chart="bar"><thead>${"<th".repeat(60_000)}</thead><tbody></tbody></figure>`));
});
