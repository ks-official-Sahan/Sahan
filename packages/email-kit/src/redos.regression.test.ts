import assert from "node:assert/strict";
import { test } from "node:test";

import { assertMailbox } from "./guards";
import { toBrevoMailbox } from "./providers/brevo-api";
import { verifyBrevoWebhook } from "./tracking";

/** Runs in well under a second when linear; the old patterns needed seconds to minutes. */
function quick(run: () => unknown) {
  const started = performance.now();
  run();
  assert.ok(performance.now() - started < 1000);
}

test("mailboxes parse as before", () => {
  assert.deepEqual(toBrevoMailbox(' "Jo Doe" <jo@example.com> '), { email: "jo@example.com", name: "Jo Doe" });
  assert.deepEqual(toBrevoMailbox("Jo Doe <jo@example.com>"), { email: "jo@example.com", name: "Jo Doe" });
  assert.deepEqual(toBrevoMailbox("<jo@example.com>"), { email: "jo@example.com" });
  assert.deepEqual(toBrevoMailbox("jo@example.com"), { email: "jo@example.com" });
  assert.equal(assertMailbox("Jo Doe  <jo@example.com>"), '"Jo Doe" <jo@example.com>');
  assert.equal(assertMailbox("<jo@example.com>"), "jo@example.com");
});

test("the bearer token is read after any amount of white space", () => {
  assert.equal(verifyBrevoWebhook({ token: "t0k", authorization: "Bearer   t0k" }), true);
  assert.equal(verifyBrevoWebhook({ token: "t0k", authorization: "Bearer" }), false);
});

test("repeated white space does not stall the parsers", () => {
  const spaces = " ".repeat(20_000);
  quick(() => toBrevoMailbox(`a${spaces}b`));
  quick(() => assert.throws(() => assertMailbox(`a${spaces}b`)));
  quick(() => verifyBrevoWebhook({ token: "t", authorization: `Bearer${"\t".repeat(20_000)}a\nb` }));
});
