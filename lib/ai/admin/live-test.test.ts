import assert from "node:assert/strict";
import { test } from "node:test";

import { liveTestGate } from "./live-test";

test("a switched-off provider is refused before any call", () => {
  assert.deepEqual(liveTestGate({ on: false, paid: false, paidAllowed: true, confirmed: true }), { ok: false, error: "off" });
});

test("a paid provider without paid use is refused, even when confirmed", () => {
  assert.deepEqual(liveTestGate({ on: true, paid: true, paidAllowed: false, confirmed: true }), { ok: false, error: "needs_paid_use" });
});

test("a paid call without the server-side confirmation is refused with costs_money", () => {
  assert.deepEqual(liveTestGate({ on: true, paid: true, paidAllowed: true, confirmed: false }), { ok: false, error: "costs_money" });
});

test("a free call needs no confirmation; a confirmed paid call runs", () => {
  assert.deepEqual(liveTestGate({ on: true, paid: false, paidAllowed: false, confirmed: false }), { ok: true });
  assert.deepEqual(liveTestGate({ on: true, paid: true, paidAllowed: true, confirmed: true }), { ok: true });
});

test("a reached limit refuses the test before the cost question", () => {
  assert.deepEqual(liveTestGate({ on: true, paid: true, paidAllowed: true, confirmed: false, limited: true }), { ok: false, error: "limit_reached" });
});
