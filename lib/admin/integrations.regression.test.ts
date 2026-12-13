import { test, afterEach } from "node:test";
import { strict as assert } from "node:assert";

import { checkResend } from "./integrations";

const saved = process.env.RESEND_API_KEY;
afterEach(() => {
  if (saved === undefined) delete process.env.RESEND_API_KEY;
  else process.env.RESEND_API_KEY = saved;
});

const restrictedKeyFetch = async () =>
  new Response(JSON.stringify({ name: "restricted_api_key", message: "scoped" }), {
    status: 401,
    headers: { "content-type": "application/json" },
  });

// Regression 0eccfe0: a send-only Resend key 401s on /domains; it is valid, so the health check must read it as reachable.
test("resend: a restricted_api_key 401 counts as reachable", async () => {
  process.env.RESEND_API_KEY = "fake-resend-key";
  const result = await checkResend(restrictedKeyFetch);
  assert.equal(result.configured, true);
  assert.equal(result.reachable, true);
});

// Regression 0eccfe0: the fix must not turn every 401 into reachable; a wrong key stays unreachable.
test("resend: a plain 401 (wrong key) stays unreachable", async () => {
  process.env.RESEND_API_KEY = "fake-resend-key";
  const result = await checkResend(async () => new Response(JSON.stringify({ name: "validation_error" }), { status: 401 }));
  assert.equal(result.reachable, false);
});
