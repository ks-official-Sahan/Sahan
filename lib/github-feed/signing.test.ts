import assert from "node:assert/strict";
import { test } from "node:test";

import { canonicalRequest, ROTATION_OVERLAP_MS, signRequest, verifyWithOverlap } from "./signing";

const NOW = Date.UTC(2026, 11, 19, 12);
const canonical = canonicalRequest("GET", "/api/github/v1", new URLSearchParams());
const signedWith = (secret: string) => signRequest(secret, canonical, Math.floor(NOW / 1000));
const previous = (secret: string, until: number) => ({ open: () => secret, until: new Date(until) });

test("the current secret verifies and never opens the previous one", () => {
  const untouched = { open: () => assert.fail("previous secret opened"), until: new Date(NOW + 1000) };
  assert.equal(verifyWithOverlap("new", untouched, canonical, signedWith("new"), NOW), true);
});

test("the rotated-out secret verifies only while its overlap runs", () => {
  const header = signedWith("old");
  assert.equal(verifyWithOverlap("new", previous("old", NOW + ROTATION_OVERLAP_MS), canonical, header, NOW), true);
  assert.equal(verifyWithOverlap("new", previous("old", NOW), canonical, header, NOW), false);
  assert.equal(verifyWithOverlap("new", previous("old", NOW - 1), canonical, header, NOW), false);
});

test("without a kept secret, or after a second rotation replaced it, the old one is refused", () => {
  const header = signedWith("oldest");
  assert.equal(verifyWithOverlap("new", null, canonical, header, NOW), false);
  assert.equal(verifyWithOverlap("newest", previous("new", NOW + ROTATION_OVERLAP_MS), canonical, header, NOW), false);
});

test("a wrong signature is refused during an overlap", () => {
  assert.equal(verifyWithOverlap("new", previous("old", NOW + 1000), canonical, signedWith("other"), NOW), false);
});
