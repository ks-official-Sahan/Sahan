import assert from "node:assert/strict";
import { test } from "node:test";

import { framingAllowed } from "./frame-policy";

const admin = ["https://sahan.dev"];
const allowed = (headers: Record<string, string>) => framingAllowed(new Headers(headers), admin);

test("no framing headers allows the frame", () => {
  assert.equal(allowed({}), true);
});

test("X-Frame-Options DENY and SAMEORIGIN refuse it", () => {
  assert.equal(allowed({ "x-frame-options": "DENY" }), false);
  assert.equal(allowed({ "x-frame-options": "sameorigin" }), false);
});

test("frame-ancestors decides and overrides X-Frame-Options", () => {
  assert.equal(allowed({ "content-security-policy": "default-src 'self'; frame-ancestors 'self'" }), false);
  assert.equal(allowed({ "content-security-policy": "frame-ancestors 'none'" }), false);
  assert.equal(allowed({ "content-security-policy": "frame-ancestors *" }), true);
  assert.equal(allowed({ "content-security-policy": "frame-ancestors https:" }), true);
  assert.equal(allowed({ "content-security-policy": "frame-ancestors 'self' https://sahan.dev", "x-frame-options": "DENY" }), true);
  assert.equal(allowed({ "content-security-policy": "frame-ancestors https://*.sahan.dev" }), false);
  assert.equal(framingAllowed(new Headers({ "content-security-policy": "frame-ancestors *.sahan.dev" }), ["https://admin.sahan.dev"]), true);
  assert.equal(allowed({ "content-security-policy": "frame-ancestors http://sahan.dev" }), false);
});

test("a report-only policy does not refuse", () => {
  assert.equal(allowed({ "content-security-policy-report-only": "frame-ancestors 'none'" }), true);
});
