import { test, describe } from "node:test";
import { strict as assert } from "node:assert";

import { parseTokenExpiry, reminderDue } from "./token-expiry";

const DAY = 86_400_000;
const NOW = Date.parse("2027-03-01T08:00:00Z");
const at = (days: number) => new Date(NOW + days * DAY).toISOString();

describe("parseTokenExpiry", () => {
  test("reads the UTC form and the +0000 form", () => {
    assert.equal(parseTokenExpiry("2027-03-01 08:00:00 UTC"), "2027-03-01T08:00:00.000Z");
    assert.equal(parseTokenExpiry("2027-03-01 08:00:00 +0000"), "2027-03-01T08:00:00.000Z");
  });

  test("null for a missing or unparseable header", () => {
    assert.equal(parseTokenExpiry(null), null);
    assert.equal(parseTokenExpiry(""), null);
    assert.equal(parseTokenExpiry("soon"), null);
  });
});

describe("reminderDue", () => {
  test("each threshold fires at its day", () => {
    assert.equal(reminderDue(at(7.5), NOW, null), 7);
    assert.equal(reminderDue(at(1.5), NOW, null), 1);
    assert.equal(reminderDue(at(0.5), NOW, null), 0);
  });

  test("days are UTC calendar days: an expiry early tomorrow is not 'today'", () => {
    // 17 hours away, but on the next date.
    assert.equal(reminderDue("2027-03-02T01:00:00.000Z", NOW, null), 1);
  });

  test("a token that expired earlier today still gets the expiry-day mail", () => {
    assert.equal(reminderDue("2027-03-01T00:30:00.000Z", NOW, null), 0);
  });

  test("an expired token owes no reminder", () => {
    assert.equal(reminderDue(at(-2), NOW, null), null);
  });

  test("5 days left with nothing sent gives 7", () => {
    assert.equal(reminderDue(at(5), NOW, null), 7);
  });

  test("5 days left with 7 already sent gives null", () => {
    assert.equal(reminderDue(at(5), NOW, { expiresAt: at(5), thresholds: [7] }), null);
  });

  test("never repeats a threshold", () => {
    assert.equal(reminderDue(at(1), NOW, { expiresAt: at(1), thresholds: [7, 1] }), null);
    assert.equal(reminderDue(at(0), NOW, { expiresAt: at(0), thresholds: [7, 1, 0] }), null);
  });

  test("a renewed expiry date starts a fresh set", () => {
    assert.equal(reminderDue(at(5), NOW, { expiresAt: at(3), thresholds: [7] }), 7);
  });

  test("no expiry gives null", () => {
    assert.equal(reminderDue(null, NOW, null), null);
  });

  test("more than 7 days left gives null", () => {
    assert.equal(reminderDue(at(8), NOW, null), null);
  });

  test("a job that missed a day still sends the most urgent one only", () => {
    assert.equal(reminderDue(at(0.5), NOW, { expiresAt: at(0.5), thresholds: [7] }), 0);
    assert.equal(reminderDue(at(0.5), NOW, { expiresAt: at(0.5), thresholds: [7, 1] }), 0);
  });

  test("an unparseable expiry gives null", () => {
    assert.equal(reminderDue("not a date", NOW, null), null);
  });
});
