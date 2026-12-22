import assert from "node:assert";
import { test } from "node:test";

import { turnstileHostnames, turnstileOutage, turnstileSecretFor, verifyTurnstile, TURNSTILE_VERIFY_URL } from "./turnstile";

const base = { secret: "s3cret", action: "contact", hostnames: ["example.com"] };

function fakeFetch(status: number, json: unknown, seen?: { url?: string; body?: string }): typeof fetch {
  return (async (url: string, init: RequestInit) => {
    if (seen) {
      seen.url = url;
      seen.body = String(init.body);
    }
    return new Response(JSON.stringify(json), { status });
  }) as unknown as typeof fetch;
}

const good = { success: true, action: "contact", hostname: "example.com" };

test("accepts a valid token and sends secret, response and remoteip", async () => {
  const seen: { url?: string; body?: string } = {};
  const result = await verifyTurnstile({ ...base, token: "tok", remoteip: "1.2.3.4", fetchImpl: fakeFetch(200, good, seen) });
  assert.deepStrictEqual(result, { ok: true });
  assert.strictEqual(seen.url, TURNSTILE_VERIFY_URL);
  const params = new URLSearchParams(seen.body);
  assert.strictEqual(params.get("secret"), "s3cret");
  assert.strictEqual(params.get("response"), "tok");
  assert.strictEqual(params.get("remoteip"), "1.2.3.4");
});

test("rejects bad tokens, a missing secret and an empty allow-list before any request", async () => {
  const boom = (() => {
    throw new Error("must not fetch");
  }) as unknown as typeof fetch;
  for (const token of [undefined, 42, "", "x".repeat(2049)]) {
    assert.strictEqual((await verifyTurnstile({ ...base, token, fetchImpl: boom })).ok, false);
  }
  assert.strictEqual((await verifyTurnstile({ ...base, token: "t", secret: undefined, fetchImpl: boom })).ok, false);
  assert.strictEqual((await verifyTurnstile({ ...base, token: "t", hostnames: [], fetchImpl: boom })).ok, false);
});

test("rejects failure, wrong action, wrong hostname, non-OK and thrown errors", async () => {
  const cases: (typeof fetch)[] = [
    fakeFetch(200, { success: false, "error-codes": ["timeout-or-duplicate"] }),
    fakeFetch(200, { ...good, action: "login" }),
    fakeFetch(200, { ...good, hostname: "evil.test" }),
    fakeFetch(500, good),
    (async () => {
      throw new Error("down");
    }) as unknown as typeof fetch,
  ];
  for (const fetchImpl of cases) {
    assert.strictEqual((await verifyTurnstile({ ...base, token: "t", fetchImpl })).ok, false);
  }
});

test("hostnames come from TURNSTILE_HOSTNAMES, else the site origins", () => {
  assert.deepStrictEqual(turnstileHostnames(["a.com", "https://b.com/x"], ["https://c.com"]), ["a.com", "b.com"]);
  assert.deepStrictEqual(turnstileHostnames([], ["https://c.com", "https://c.com/"]), ["c.com"]);
  assert.deepStrictEqual(turnstileHostnames([], []), []);
});

test("retries once on a 5xx or a network error, with the same idempotency key", async () => {
  const keys: (string | null)[] = [];
  const flaky = (first: () => Response) =>
    (async (_url: string, init: RequestInit) => {
      keys.push(new URLSearchParams(String(init.body)).get("idempotency_key"));
      if (keys.length % 2 === 1) return first();
      return new Response(JSON.stringify(good), { status: 200 });
    }) as unknown as typeof fetch;
  assert.deepStrictEqual(await verifyTurnstile({ ...base, token: "t", fetchImpl: flaky(() => new Response("", { status: 503 })) }), { ok: true });
  assert.deepStrictEqual(
    await verifyTurnstile({
      ...base,
      token: "t",
      fetchImpl: flaky(() => {
        throw new Error("offline");
      }),
    }),
    { ok: true }
  );
  assert.equal(keys.length, 4);
  assert.ok(keys[0] && keys[0] === keys[1] && keys[2] === keys[3] && keys[0] !== keys[2]);
});

test("an outage is a network failure or a 5xx, never a refusal", () => {
  assert.equal(turnstileOutage({ ok: false, reason: "network" }), true);
  assert.equal(turnstileOutage({ ok: false, reason: "http-503" }), true);
  for (const reason of ["bad-token", "http-400", "failed:invalid-input-response", "action-mismatch", "hostname-mismatch", "no-secret"]) {
    assert.equal(turnstileOutage({ ok: false, reason }), false, reason);
  }
  assert.equal(turnstileOutage({ ok: true }), false);
});

test("the test keys pass in dev only; anywhere else their answer is refused", async () => {
  const secret = turnstileSecretFor("live", true);
  assert.notEqual(secret, "live");
  assert.equal(turnstileSecretFor(undefined, true), undefined);
  assert.equal(turnstileSecretFor("live"), "live");
  const answer = { success: true, hostname: "example.com" };
  const check = (testKeys: boolean | undefined, key: string | undefined) => verifyTurnstile({ ...base, secret: key, token: "t", testKeys, fetchImpl: fakeFetch(200, answer) });
  assert.equal((await check(true, secret)).ok, true);
  assert.equal((await check(undefined, secret)).ok, false);
  assert.equal((await check(true, "live")).ok, false);
});
