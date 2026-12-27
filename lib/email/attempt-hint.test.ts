import assert from "node:assert/strict";
import { test } from "node:test";

import { attemptHint } from "./attempt-hint";

test("a known error class gets its advice", () => {
  assert.match(attemptHint("brevo_ip_not_authorised") ?? "", /Authorised IPs/);
  assert.match(attemptHint("smtp_EAUTH") ?? "", /refused the login/);
});

test("an unknown, empty or missing class gets none", () => {
  for (const value of ["no_such_class", "", null, undefined, "toString", "constructor"]) assert.equal(attemptHint(value), null, String(value));
});
