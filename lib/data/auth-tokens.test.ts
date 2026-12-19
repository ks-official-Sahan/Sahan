import { strict as assert } from "node:assert";
import { test } from "node:test";

import { setsPassword } from "./auth-tokens";

test("setsPassword: only invite and password-reset links may set a password", () => {
  assert.equal(setsPassword("INVITE"), true);
  assert.equal(setsPassword("PASSWORD_RESET"), true);
  assert.equal(setsPassword("EMAIL_CHANGE"), false);
});
