import assert from "node:assert/strict";
import { test } from "node:test";

import { replyToFor } from "./reply-to";

test("a message without a reply-to answers to the first owner address", () => {
  assert.equal(replyToFor(undefined, ["owner@example.com", "second@example.com"]), "owner@example.com");
});

test("a message keeps its own reply-to", () => {
  assert.equal(replyToFor("visitor@example.com", ["owner@example.com"]), "visitor@example.com");
});

test("no owner address, or a malformed one, means no reply-to rather than a failed send", () => {
  assert.equal(replyToFor(undefined, undefined), undefined);
  assert.equal(replyToFor(undefined, []), undefined);
  assert.equal(replyToFor(undefined, ["not an address"]), undefined);
  assert.equal(replyToFor(undefined, ["Owner <owner@example.com>"]), undefined);
});
