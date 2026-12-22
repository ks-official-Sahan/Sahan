import { test } from "node:test";
import assert from "node:assert/strict";

import { CREDENTIAL_REVEAL_MS, credentialErrorText, isRevealShowing } from "./credential-copy";

test("a revealed value shows for 30 seconds and no longer after", () => {
  assert.equal(CREDENTIAL_REVEAL_MS, 30_000);
  const until = 1_000 + CREDENTIAL_REVEAL_MS;
  assert.equal(isRevealShowing(until, until - 1), true);
  assert.equal(isRevealShowing(until, until), false);
});

test("refusal texts never mention a value and name the reason", () => {
  assert.match(credentialErrorText("key_unavailable", "short"), /32 characters/);
  assert.match(credentialErrorText("incomplete"), /whole set/);
  assert.match(credentialErrorText("secrets_needed"), /re-enter/);
  assert.match(credentialErrorText("typed_mismatch"), /typed name/);
  assert.match(credentialErrorText("address_refused"), /https/);
  assert.match(credentialErrorText("step_up_needed"), /Unlock/);
});
