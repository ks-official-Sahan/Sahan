import assert from "node:assert/strict";
import { after, before, mock, test } from "node:test";

import { acceptedSignInLink, signInLink } from "./links";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 27);
const KEYS = { ADMIN_LOGIN_UNLOCK_SECRET: "u".repeat(40), AUTH_SECRET: "a".repeat(40) };
const saved = Object.fromEntries(Object.keys(KEYS).map((key) => [key, process.env[key]]));

before(() => {
  Object.assign(process.env, KEYS);
  // The probe that picks the live domain is the only network call.
  mock.method(globalThis, "fetch", async () => Response.json({ ok: true }));
});
after(() => {
  mock.restoreAll();
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

test("a sign-in link is accepted back until it expires", async () => {
  const link = await signInLink("/admin/leads", NOW);
  assert.ok(link.expiresAt && link.expiresAt.getTime() > NOW + DAY);
  const accepted = await acceptedSignInLink(link.url, NOW);
  assert.equal(accepted?.url, link.url);
  assert.equal(await acceptedSignInLink(link.url, link.expiresAt.getTime() + 1000), null);
});

test("a link on another host comes back on this site's host", async () => {
  const link = await signInLink("/admin", NOW);
  const { pathname, search } = new URL(link.url);
  assert.equal((await acceptedSignInLink(`https://evil.example${pathname}${search}`, NOW))?.url, link.url);
});

test("a changed code, another page and plain text are refused", async () => {
  const { url } = await signInLink("/admin", NOW);
  const changed = new URL(url);
  const at = changed.pathname.length - 2;
  changed.pathname = `${changed.pathname.slice(0, at)}${changed.pathname[at] === "A" ? "B" : "A"}${changed.pathname.slice(at + 1)}`;
  assert.equal(await acceptedSignInLink(changed.href, NOW), null);
  assert.equal(await acceptedSignInLink("https://site.test/admin", NOW), null);
  assert.equal(await acceptedSignInLink("not a link", NOW), null);
});

test("rotating the unlock secret ends every link, and without the gate the link is the plain page", async () => {
  const link = await signInLink("/admin", NOW);
  process.env.ADMIN_LOGIN_UNLOCK_SECRET = "z".repeat(40);
  assert.equal(await acceptedSignInLink(link.url, NOW), null);
  delete process.env.ADMIN_LOGIN_UNLOCK_SECRET;
  const plain = await signInLink("/admin/works", NOW);
  assert.equal(new URL(plain.url).pathname, "/admin/works");
  assert.equal(plain.expiresAt, null);
  process.env.ADMIN_LOGIN_UNLOCK_SECRET = KEYS.ADMIN_LOGIN_UNLOCK_SECRET;
});
