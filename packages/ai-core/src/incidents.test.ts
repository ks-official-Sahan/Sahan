import assert from "node:assert/strict";
import { test } from "node:test";

import { countsAsFailure, INCIDENT_AFTER, nextHealth, outcomeOf, purposeDown } from "./incidents";

test("timeouts, network errors, 5xx and 401-404 count; rate limits, refusals and invalid output do not", () => {
  for (const cls of ["timeout", "transport", "network", "http_500", "http_503", "http_599", "http_401", "http_402", "http_403", "http_404"]) {
    assert.equal(countsAsFailure(cls), true, cls);
  }
  for (const cls of ["http_429", "http_400", "refused", "truncated", "invalid_output", "schema_enforcement_failed", "empty_response", "provider_error", "cancelled", "aborted", "no_provider"]) {
    assert.equal(countsAsFailure(cls), false, cls);
  }
});

test("outcomeOf: a success is ok, a counted failure is its class, anything else is no outcome", () => {
  assert.deepEqual(outcomeOf(true), { ok: true });
  assert.deepEqual(outcomeOf(false, "http_503"), { ok: false, errorClass: "http_503" });
  assert.equal(outcomeOf(false, "http_429"), null);
  assert.equal(outcomeOf(false, "refused"), null);
  assert.equal(outcomeOf(false), null);
});

test("three failures in a row open an incident, not two", () => {
  const start = { failures: 0, open: false };
  const one = nextHealth(start, { ok: false, errorClass: "timeout" });
  assert.equal(INCIDENT_AFTER, 3);
  assert.deepEqual(one, { failures: 1, open: false, transition: null });
  const two = nextHealth(one, { ok: false, errorClass: "timeout" });
  assert.deepEqual(two, { failures: 2, open: false, transition: null });
  const three = nextHealth(two, { ok: false, errorClass: "http_500" });
  assert.deepEqual(three, { failures: 3, open: true, transition: "opened" });
});

test("a failure during an open incident keeps it open and does not open it again", () => {
  const next = nextHealth({ failures: 5, open: true }, { ok: false, errorClass: "timeout" });
  assert.deepEqual(next, { failures: 6, open: true, transition: null });
});

test("the next success closes an open incident and resets the count; a success on a healthy provider is silent", () => {
  assert.deepEqual(nextHealth({ failures: 4, open: true }, { ok: true }), { failures: 0, open: false, transition: "closed" });
  assert.deepEqual(nextHealth({ failures: 2, open: false }, { ok: true }), { failures: 0, open: false, transition: null });
});

test("an outcome that does not count leaves the run of failures as it was", () => {
  const before = { failures: 2, open: false };
  assert.deepEqual(nextHealth(before, null), { failures: 2, open: false, transition: null });
  // A rate limit between two failures does not break the run.
  const afterLimit = nextHealth(before, outcomeOf(false, "http_429"));
  assert.deepEqual(afterLimit, { failures: 2, open: false, transition: null });
});

test("a purpose is down only when it has providers and every one of them has an open incident", () => {
  const open = new Set(["openai"]);
  assert.equal(purposeDown(["openai", "groq"], open), false);
  assert.equal(purposeDown(["openai"], open), true);
  assert.equal(purposeDown(["openai", "groq"], new Set(["openai", "groq"])), true);
  // Nothing configured is not "down": there was no working provider to lose.
  assert.equal(purposeDown([], open), false);
});
