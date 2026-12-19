import assert from "node:assert/strict";
import { test } from "node:test";

import { rateLimitHeaders, requestId } from "./rate-headers";

const rule = { windowSeconds: 60, max: 30, failMode: "closed" } as const;

test("rateLimitHeaders describes the policy and what is left", () => {
  const headers = rateLimitHeaders(rule, { ok: true, remaining: 12, resetSeconds: 41, degraded: false });
  assert.deepEqual(headers, { "RateLimit-Policy": "30;w=60", "RateLimit-Limit": "30", "RateLimit-Remaining": "12", "RateLimit-Reset": "41" });
});

test("rateLimitHeaders adds Retry-After on a refusal and never goes negative", () => {
  const headers = rateLimitHeaders(rule, { ok: false, remaining: -2, resetSeconds: 0, degraded: false });
  assert.equal(headers["RateLimit-Remaining"], "0");
  assert.equal(headers["Retry-After"], "1");
});

test("requestId keeps a sane caller id and replaces anything else", () => {
  assert.equal(requestId(new Headers({ "x-request-id": "abc-123_def.456" })), "abc-123_def.456");
  for (const bad of ["short", "has space here!", "x".repeat(200), "a;b=c<script>"]) {
    const id = requestId(new Headers({ "x-request-id": bad }));
    assert.notEqual(id, bad);
    assert.match(id, /^[0-9a-f-]{36}$/);
  }
  assert.match(requestId(new Headers()), /^[0-9a-f-]{36}$/);
});
