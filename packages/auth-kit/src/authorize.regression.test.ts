import assert from "node:assert/strict";
import { test } from "node:test";

import { createAuthorize, type AuthorizeDeps } from "./authorize";
import { MemoryKv } from "./cache/memory";
import { createMfa } from "./mfa/mfa";
import { hashPassword } from "./password";
import { createSessionStore } from "./session/store";
import { FakeAdapter } from "./test-support/fake-adapter";

const AUTH_SECRET = "test-auth-secret-0123456789-abcdefghijklmnop";

async function harness(limit: AuthorizeDeps["limit"]) {
  const adapter = new FakeAdapter();
  const kv = new MemoryKv();
  const sessionStore = createSessionStore({ adapter, kv, authSecret: AUTH_SECRET });
  const mfa = createMfa({
    adapter,
    authSecret: AUTH_SECRET,
    limit: async () => ({ ok: true }),
    sendEmail: async () => ({ ok: true }),
    audit: async () => undefined,
    claimOnce: async () => true,
    renderMfaCode: ({ code }) => ({ subject: "code", html: code, text: `code ${code}` }),
  });
  const deps: AuthorizeDeps = {
    adapter,
    authSecret: AUTH_SECRET,
    keyPrefix: "test:",
    sessionStore,
    mfa,
    bootstrap: async () => undefined,
    loginFailureWindowSeconds: 900,
    loginFailureMaxAttempts: 5,
    limit,
    failures: { reserve: async () => 1, clear: async () => undefined },
    audit: async () => undefined,
    warn: () => undefined,
    after: (fn) => fn(),
    sendKnownDeviceEmail: async () => undefined,
  };
  const user = adapter.addUser({
    email: "owner@example.com",
    passwordHash: await hashPassword("right-password"),
    role: "DEVELOPER",
    name: "Owner",
  });
  return { authorize: createAuthorize(deps), user };
}

// Regression e1343d2: with no resolvable client IP, the per-IP sign-in limit locked out real admins; unknown IP must skip that limit.
test("sign-in with an unknown client IP is not refused by the per-IP limiter", async () => {
  const ipLimited = async (key: string) => ({ ok: !key.startsWith("login:ip") });
  const { authorize, user } = await harness(ipLimited);
  const result = await authorize({ email: user.email, password: "right-password" }, { headers: new Headers({ "user-agent": "Mozilla/5.0" }) });
  assert.equal(result.kind, "signed_in");
});
