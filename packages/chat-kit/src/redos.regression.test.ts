import assert from "node:assert/strict";
import { test } from "node:test";

import { filterModelOutput } from "./guard";
import { extractContact } from "./lead";

/** Runs in well under a second when linear; the old patterns needed seconds to minutes. */
function quick(run: () => unknown) {
  const started = performance.now();
  run();
  assert.ok(performance.now() - started < 1000);
}

test("tags are removed without building a new one, and a lone < stays", () => {
  assert.equal(filterModelOutput("<<b>script>x"), "script>x");
  assert.equal(filterModelOutput("3 < 5"), "3 < 5");
});

test("repeated characters do not stall a reply or a visitor message", () => {
  quick(() => filterModelOutput("<".repeat(100_000)));
  quick(() => filterModelOutput("](".repeat(50_000)));
  quick(() => extractContact("a".repeat(100_000)));
});

test("an address inside a sentence is still found", () => {
  assert.equal(extractContact("write to (Jo.Doe+x@mail.example.com) please").email, "jo.doe+x@mail.example.com");
});
