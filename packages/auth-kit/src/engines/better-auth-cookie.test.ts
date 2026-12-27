import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";

import { createSessionCookieCheck } from "./better-auth-cookie";

const NAME = "__Host-app_session";
const SECRET = "test-only-secret-test-only-secret-1234";
/** The value Better Auth sets: `token.signature`, where the signature is HMAC-SHA256 of the token in base64. */
const signed = (token: string, secret = SECRET) => `${token}.${createHmac("sha256", secret).update(token).digest("base64")}`;
const request = (value?: string) => ({ headers: new Headers(), cookies: { get: (name: string) => (name === NAME && value !== undefined ? { value } : undefined) } });
const { hasSessionCookie, sessionCookies } = createSessionCookieCheck({ cookieName: NAME, secret: SECRET });

test("a cookie this server signed passes, also still percent-encoded", async () => {
  const value = signed("kq3vXo7mD1tYh2LrPz9sWb4uNc6eAf8g");
  assert.equal(await hasSessionCookie(request(value)), true);
  assert.equal(await hasSessionCookie(request(encodeURIComponent(value))), true);
  assert.deepEqual(sessionCookies, [NAME, `${NAME}_data`]);
});

test("a cookie nobody signed, or signed with another secret, does not", async () => {
  const good = signed("token");
  for (const value of [undefined, "", "x", "forged.value", "token.", `.${good.split(".")[1]}`, signed("token", "another-secret-another-secret-12345"), good.replace("token", "other"), `${good}x`, "%E0%A4%A"]) {
    assert.equal(await hasSessionCookie(request(value)), false, String(value));
  }
});

test("without a secret the check is presence only", async () => {
  const loose = createSessionCookieCheck({ cookieName: NAME });
  assert.equal(await loose.hasSessionCookie(request("anything")), true);
  assert.equal(await loose.hasSessionCookie(request()), false);
});
