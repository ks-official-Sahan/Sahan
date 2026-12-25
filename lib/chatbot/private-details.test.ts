import assert from "node:assert/strict";
import { test } from "node:test";

import { privateDetailIn } from "./private-details";

test("finds a secret, an email address and a phone number, without repeating them", () => {
  assert.equal(privateDetailIn("Use gsk_abcdefghij1234567890abcdef to sign in."), "a secret key or token");
  assert.equal(privateDetailIn("Write to nimal@example.lk for this."), "an email address");
  assert.equal(privateDetailIn("Call +94 77 123 4567 today."), "a phone number");
  assert.equal(privateDetailIn("Call 077-123-4567 today."), "a phone number");
});

test("ordinary answers pass, dates and year ranges included", () => {
  assert.equal(privateDetailIn("A small site takes 2 to 3 weeks and starts at $1,500."), null);
  assert.equal(privateDetailIn("I worked there 2019-2024, then from 2024-06-01."), null);
  assert.equal(privateDetailIn("I worked there 2019 – 2024."), null);
});

test("digits shaped like a year range do not hide a longer number", () => {
  assert.equal(privateDetailIn("Call +94 2019-2024."), "a phone number");
  assert.equal(privateDetailIn("Call 2019-2024 123."), "a phone number");
});
