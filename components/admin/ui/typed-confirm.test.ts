import { test } from "node:test";
import assert from "node:assert/strict";

import { typedConfirmMatches } from "./typed-confirm";

test("a typed confirmation matches the expected name exactly, ignoring surrounding spaces only", () => {
  assert.equal(typedConfirmMatches("Anthropic (Claude)", "Anthropic (Claude)"), true);
  assert.equal(typedConfirmMatches("  Anthropic (Claude)  ", "Anthropic (Claude)"), true);
  assert.equal(typedConfirmMatches("anthropic (claude)", "Anthropic (Claude)"), false);
  assert.equal(typedConfirmMatches("", "Voyage"), false);
});
