import assert from "node:assert/strict";
import { test } from "node:test";

import { buildPublicCsp } from "./public-csp";

const directive = (csp: string, name: string) => csp.split("; ").find((part) => part.startsWith(`${name} `)) ?? "";

test("the production policy never allows eval, plugins, framing or a foreign form target", () => {
  const csp = buildPublicCsp();
  for (const rule of ["default-src 'self'", "base-uri 'self'", "object-src 'none'", "frame-ancestors 'none'", "form-action 'self'", "upgrade-insecure-requests"]) {
    assert.ok(csp.split("; ").includes(rule), rule);
  }
  assert.doesNotMatch(csp, /unsafe-eval/);
  assert.doesNotMatch(csp, /\*/, "no wildcard source");
});

test("scripts load from the site and the Turnstile host only", () => {
  assert.equal(directive(buildPublicCsp(), "script-src"), "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com");
  assert.equal(directive(buildPublicCsp(), "connect-src"), "connect-src 'self'");
});

test("only the dev policy adds eval and the reload socket, and it does not upgrade http", () => {
  const dev = buildPublicCsp({ dev: true });
  assert.match(directive(dev, "script-src"), /'unsafe-eval'/);
  assert.match(directive(dev, "connect-src"), /ws: wss:$/);
  assert.doesNotMatch(dev, /upgrade-insecure-requests/);
});
