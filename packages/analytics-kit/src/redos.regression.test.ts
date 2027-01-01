import assert from "node:assert/strict";
import { test } from "node:test";

import { normalizePath } from "./classify";

/** Runs in well under a second when linear; the old patterns needed seconds to minutes. */
function quick(run: () => unknown) {
  const started = performance.now();
  run();
  assert.ok(performance.now() - started < 1000);
}

test("a long run of slashes does not stall the page path check", () => {
  assert.equal(normalizePath("/works//"), "/works");
  assert.equal(normalizePath("//"), null);
  quick(() => assert.equal(normalizePath(`/a${"/".repeat(100_000)}b`), null));
});
