import assert from "node:assert/strict";
import { test } from "node:test";

import { readStepUp, signStepUp, stepUpOpen, stepUpSecondsLeft } from "./step-up";

const SECRET = "test-secret-at-least-32-characters-long";
const step = { challengeId: "8b5f7d1e-2c4a-4f2b-9e1a-0c3d5e7f9a1b", action: "mask:self:on" };

test("a ticket reads back as the challenge and action it was signed for", () => {
  assert.deepEqual(readStepUp(SECRET, "user-1", signStepUp(SECRET, "user-1", step)), step);
});

test("a ticket is refused for another user, another secret, or a changed action", () => {
  const ticket = signStepUp(SECRET, "user-1", step);
  assert.equal(readStepUp(SECRET, "user-2", ticket), null);
  assert.equal(readStepUp("another-secret-at-least-32-characters", "user-1", ticket), null);
  const [id, , signature] = ticket.split(".");
  const swapped = [id, Buffer.from("mask:global:on").toString("base64url"), signature].join(".");
  assert.equal(readStepUp(SECRET, "user-1", swapped), null);
});

test("malformed tickets are refused", () => {
  for (const ticket of [undefined, null, 42, "", "a.b", "a.b.c.d", "..", "x".repeat(2000)]) {
    assert.equal(readStepUp(SECRET, "user-1", ticket), null, String(ticket));
  }
});

const MINUTE = 60_000;
const at = new Date("2026-12-22T10:00:00.000Z");

test("the step-up window is open for 30 minutes and closed at the exact edge", () => {
  assert.equal(stepUpOpen(at, new Date(at.getTime())), true);
  assert.equal(stepUpOpen(at, new Date(at.getTime() + 30 * MINUTE - 1)), true);
  assert.equal(stepUpOpen(at, new Date(at.getTime() + 30 * MINUTE)), false);
  assert.equal(stepUpOpen(at, new Date(at.getTime() + 31 * MINUTE)), false);
});

test("a step-up time in the future is not valid, and no step-up is never valid", () => {
  assert.equal(stepUpOpen(new Date(at.getTime() + 1), at), false);
  assert.equal(stepUpOpen(null, at), false);
});

test("seconds left round up while open and are 0 once closed", () => {
  assert.equal(stepUpSecondsLeft(at, at), 1800);
  assert.equal(stepUpSecondsLeft(at, new Date(at.getTime() + 30 * MINUTE - 1)), 1);
  assert.equal(stepUpSecondsLeft(at, new Date(at.getTime() + 30 * MINUTE)), 0);
  assert.equal(stepUpSecondsLeft(null, at), 0);
});
