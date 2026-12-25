import assert from "node:assert/strict";
import { test } from "node:test";

import { unlockFailure, unlockFormHeaders, unlockFormHtml, unlockFormPath } from "./unlock-form";

const UNLOCK_FORM_HEADERS = unlockFormHeaders(false);

test("a usable unlock path is accepted and normalized", () => {
  assert.equal(unlockFormPath("/k/3f9a7c2e"), "/k/3f9a7c2e");
  assert.equal(unlockFormPath("  /admin/open-sesame-42/  "), "/admin/open-sesame-42");
  assert.equal(unlockFormPath("/a_b-c/d-e_f"), "/a_b-c/d-e_f");
});

test("unset, short, oddly shaped or reserved paths turn the form off", () => {
  for (const raw of [undefined, "", "   ", "/short", "k/3f9a7c2e", "/k//3f9a7c2e", "/k/3f9a?x=1", "/k/3f9a.html", "/k/%2e%2e/x", `/${"a".repeat(130)}`]) {
    assert.equal(unlockFormPath(raw), null, String(raw));
  }
  for (const raw of ["/api/unlock-now", "/_next/unlock-now", "/admin/login", "/admin/login/extra", "/admin/forgot-password", "/admin/set-password", "/admin/locked"]) {
    assert.equal(unlockFormPath(raw), null, raw);
  }
});

test("the form posts a password field to its own path and never puts the secret in a URL", () => {
  const html = unlockFormHtml({ action: "/k/3f9a7c2e", failed: false });
  assert.match(html, /<form method="post" action="\/k\/3f9a7c2e"/);
  assert.match(html, /name="secret" type="password" autocomplete="current-password"/);
  assert.doesNotMatch(html, /role="alert"/);
  assert.match(unlockFormHtml({ action: "/k/3f9a7c2e", failed: "secret" }), /role="alert"/);
});

test("the page is never cached, indexed, framed or referred on", () => {
  assert.match(UNLOCK_FORM_HEADERS["Cache-Control"], /no-store/);
  // no-referrer makes the browser send Origin: null on the form's POST, which fails the origin check.
  assert.equal(UNLOCK_FORM_HEADERS["Referrer-Policy"], "same-origin");
  assert.match(UNLOCK_FORM_HEADERS["Content-Security-Policy"], /form-action 'self'/);
  assert.match(UNLOCK_FORM_HEADERS["Content-Security-Policy"], /frame-ancestors 'none'/);
});

test("turnstile adds the widget and opens the policy to Cloudflare only", () => {
  const off = unlockFormHtml({ action: "/k/3f9a7c2e", failed: false });
  assert.doesNotMatch(off, /class="cf-turnstile"|<script src/);
  assert.doesNotMatch(UNLOCK_FORM_HEADERS["Content-Security-Policy"], /cloudflare/);

  const on = unlockFormHtml({ action: "/k/3f9a7c2e", failed: "check", turnstile: true });
  assert.match(on, /class="cf-turnstile" data-sitekey="[^"]+" data-action="admin-unlock"/);
  assert.match(on, /<script src="https:\/\/challenges\.cloudflare\.com\/turnstile\/v0\/api\.js" async defer><\/script>/);
  // The flexible widget needs 300px; a phone's card is narrower, so the page script picks compact.
  assert.match(on, /clientWidth<300\)w\.dataset\.size="compact"/);
  // Shown only when Cloudflare needs a tap, so no empty gap sits above the button.
  assert.match(on, /data-appearance="interaction-only"/);
  for (const name of ["tsShow", "tsDone", "tsWait"]) assert.ok(on.includes(`window.${name}=`) && on.includes(`="${name}"`));
  // A failed person check must not read as a wrong secret.
  assert.doesNotMatch(on, /Check the secret/);
  const csp = unlockFormHeaders(true)["Content-Security-Policy"];
  assert.match(csp, /script-src 'sha256-[^']+' https:\/\/challenges\.cloudflare\.com;/);
  assert.match(csp, /frame-src https:\/\/challenges\.cloudflare\.com;/);
  assert.doesNotMatch(csp, /script-src[^;]*'unsafe-inline'/);
  // The portrait is the only image, from this site's own Cloudinary account and no other.
  assert.match(csp, /img-src 'self' https:\/\/res\.cloudinary\.com\/[\w-]+\/;/);
  assert.match(on, /<img src="https:\/\/res\.cloudinary\.com\/[\w-]+\/image\/upload\/[^"]+\/me\/sahan-mark"/);
});

test("the secret field has a Show button, and the policy allows that one script by its hash", async () => {
  const { createHash } = await import("node:crypto");
  const html = unlockFormHtml({ action: "/k/3f9a7c2e", failed: false });
  // Hidden until the script runs, so a browser without scripts shows no dead button.
  assert.match(html, /<button type="button" id="toggle" class="toggle" aria-controls="secret" aria-pressed="false" hidden>Show<\/button>/);
  const script = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1] ?? "";
  const hash = createHash("sha256").update(script).digest("base64");
  for (const turnstile of [false, true]) {
    const csp = unlockFormHeaders(turnstile)["Content-Security-Policy"];
    assert.ok(csp.includes(`script-src 'sha256-${hash}'`), csp);
    assert.doesNotMatch(csp, /'unsafe-inline'[^;]*script|script-src[^;]*'unsafe-inline'/);
  }
});

test("the failure cookie picks a fixed message and nothing else", () => {
  assert.equal(unlockFailure("secret"), "secret");
  assert.equal(unlockFailure("check"), "check");
  for (const value of [undefined, "", "Secret", "<script>alert(1)</script>", "secret check"]) assert.equal(unlockFailure(value), false);
});
