import assert from "node:assert/strict";
import { test } from "node:test";

import { matchCommand } from "./command-match";

test("empty query matches everything with no highlight", () => {
  assert.deepEqual(matchCommand("  ", "Leads"), { score: 0, indices: [] });
});

test("substring matches highlight contiguous letters, case-insensitive", () => {
  assert.deepEqual(matchCommand("LEA", "Leads")?.indices, [0, 1, 2]);
});

test("scattered letters match in order and fail out of order", () => {
  assert.deepEqual(matchCommand("bkp", "Backups")?.indices, [0, 3, 5]);
  assert.equal(matchCommand("pkb", "Backups"), null);
});

test("word-start and substring matches outrank scattered ones", () => {
  const prefix = matchCommand("set", "Settings")!.score;
  const mid = matchCommand("set", "Reset")!.score;
  const scattered = matchCommand("set", "Sessions list")!.score;
  assert.ok(prefix > mid && mid > scattered);
});
