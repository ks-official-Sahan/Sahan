import assert from "node:assert/strict";
import { test } from "node:test";

import { EmailGuardError } from "@sahan-sac/email-kit/guards";
import {
  accountCreated,
  contactAutoReply,
  contactNotify,
  draftAnswersReady,
  emailChangeVerify,
  emailChanged,
  feedbackApproved,
  feedbackInvite,
  feedbackNotify,
  feedbackThanks,
  forcedLogout,
  integrationAlert,
  limitAlert,
  monitorAlert,
  providerAlert,
  signInLinkMail,
  invite,
  mfaCode,
  mfaToggled,
  newLogin,
  passwordChanged,
  passwordReset,
  siteAlert,
  tokenExpiry,
  topicReady,
  type Rendered,
} from "./index";
import { oneLine } from "@sahan-sac/email-kit/layout";

const XSS = `<script>alert(1)</script><img src=x onerror="alert(2)">`;
const NAME = `Eve\r\nBcc: victim@example.com ${XSS}`;
const URL_OK = "https://example.com/admin/set-password?token=abc.def";

function assertSafe(rendered: Rendered) {
  assert.equal(/[\r\n]/.test(rendered.subject), false, `subject has a line break: ${rendered.subject}`);
  assert.ok(rendered.subject.length <= 200);
  assert.equal(rendered.html.includes("<script"), false, "raw <script> in html");
  assert.equal(/<img[^>]*onerror/i.test(rendered.html), false, "live onerror handler in html");
  assert.ok(rendered.html.startsWith("<!doctype html>"));
  assert.ok(rendered.text.length > 0);
}

test("oneLine flattens whitespace and cuts to a length", () => {
  assert.equal(oneLine("a\r\nb\t c"), "a b c");
  assert.equal(oneLine("x".repeat(100), 10), "xxxxxxxxx…");
});

test("every template survives hostile names, and subjects stay on one line", () => {
  const device = { name: NAME, ip: XSS, browser: XSS, os: XSS, when: XSS };
  for (const rendered of [
    mfaCode({ name: NAME, code: "123456", minutes: 10 }),
    newLogin(device),
    passwordChanged(device),
    mfaToggled({ ...device, enabled: true }),
    mfaToggled({ ...device, enabled: false }),
    forcedLogout({ name: NAME, by: NAME, reason: XSS }),
    invite({ name: NAME, inviterName: NAME, role: XSS, url: URL_OK, expiresHours: 48 }),
    passwordReset({ name: NAME, url: URL_OK, expiresMinutes: 30 }),
    contactNotify({ name: NAME, email: `a@b.cd${XSS}`, subject: XSS, message: XSS, receivedAt: XSS, adminUrl: URL_OK }),
    contactAutoReply({ name: NAME }),
    topicReady({ title: NAME, url: URL_OK }),
    draftAnswersReady({ count: 2, url: URL_OK }),
    tokenExpiry({ daysLeft: 7, expiresAt: XSS }),
    siteAlert({ title: NAME, lines: [XSS] }),
  ]) {
    assertSafe(rendered);
  }
});

test("hostile text appears escaped in the html body", () => {
  const rendered = contactNotify({ name: "Eve", email: "eve@example.com", message: XSS, receivedAt: "now" });
  assert.ok(rendered.html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(rendered.text.includes("<script>alert(1)</script>"), "the plain text part keeps the literal text");
});

test("line breaks in a contact message become <br> and stay out of the subject", () => {
  const rendered = contactNotify({ name: "Eve", email: "eve@example.com", message: "one\ntwo", receivedAt: "now" });
  assert.ok(rendered.html.includes("one<br>two"));
  assert.equal(rendered.subject, "New message from Eve");
});

test("links must be http or https, and the address is escaped", () => {
  for (const bad of ["javascript:alert(1)", "data:text/html,x", "not a url"]) {
    assert.throws(() => passwordReset({ url: bad, expiresMinutes: 30 }), EmailGuardError);
    assert.throws(() => invite({ inviterName: "Owner", role: "Editor", url: bad, expiresHours: 48 }), EmailGuardError);
  }
  const rendered = passwordReset({ url: "https://example.com/a?x=1&y=2", expiresMinutes: 30 });
  assert.ok(rendered.html.includes('href="https://example.com/a?x=1&amp;y=2"'));
  assert.ok(rendered.text.includes("https://example.com/a?x=1&y=2"));
});

test("the content of each email is what the recipient needs", () => {
  const code = mfaCode({ name: "Sahan", code: "482913", minutes: 10 });
  assert.ok(code.subject.includes("482913"));
  assert.ok(code.text.includes("expires in 10 minutes"));
  assert.ok(code.subject.startsWith("Your sign-in code"));
  const stepUp = mfaCode({ name: "Sahan", code: "482913", minutes: 10, purpose: "STEP_UP" });
  assert.ok(stepUp.subject.startsWith("Your confirmation code"));
  assert.ok(stepUp.text.includes("confirm a security change"));

  const reset = passwordReset({ url: URL_OK, expiresMinutes: 30 });
  assert.ok(reset.text.includes(URL_OK));
  assert.ok(reset.text.includes("30 minutes"));

  assert.ok(invite({ inviterName: "Owner", role: "Editor", url: URL_OK, expiresHours: 48 }).text.includes("48 hours"));
  assert.ok(mfaToggled({ when: "now", enabled: false }).subject.includes("turned off"));
  assert.ok(forcedLogout({ by: "Owner" }).text.includes("by Owner"));
  assert.ok(contactAutoReply({ name: "Eve" }).subject.includes("Eve"));
});

test("a missing name falls back to a neutral greeting", () => {
  assert.ok(newLogin({ when: "now" }).text.includes("Hi there"));
});

test("account emails carry a sign-in link, and their copies carry no link at all", () => {
  const signInUrl = "https://example.com/s/abc.def";
  const emails = [
    (copy: boolean) => invite({ inviterName: "Owner", role: "EDITOR", url: "https://example.com/a/tok.tag", expiresHours: 72, signInUrl }, { copy }),
    (copy: boolean) => passwordReset({ url: "https://example.com/a/tok.tag", expiresMinutes: 60, signInUrl }, { copy }),
    (copy: boolean) => accountCreated({ creatorName: "Owner", role: "EDITOR", signInUrl }, { copy }),
  ];
  for (const render of emails) {
    const original = render(false);
    assert.ok(original.text.includes(signInUrl));
    const copy = render(true);
    assert.ok(copy.subject.startsWith("Copy: "));
    for (const body of [copy.html, copy.text]) {
      assert.ok(!body.includes("https://example.com/"), body);
    }
  }
});

test("a new sign-in alert carries the sign-in link and its end date, and still goes out without one", () => {
  const url = "https://example.com/s/abc.def";
  const withLink = newLogin({ when: "now", signIn: { url, validUntil: "9 Jan 2027, 10:00 UTC" } });
  for (const body of [withLink.html, withLink.text]) {
    assert.ok(body.includes(url));
    assert.ok(body.includes("works until 9 Jan 2027, 10:00 UTC"));
    assert.ok(body.includes("Your password is still needed"));
  }
  // The hidden-login gate is off: a plain admin address that never ends.
  assert.ok(!newLogin({ when: "now", signIn: { url, validUntil: null } }).text.includes("works until"));
  const without = newLogin({ when: "now" });
  assert.ok(!without.text.includes("http"));
  assert.ok(without.text.includes("Not you?"));
});

test("the token reminder states the real days left", () => {
  const subject = (daysLeft: number) => tokenExpiry({ daysLeft, expiresAt: "now" }).subject;
  assert.deepEqual([0, 1, 5].map(subject), ["GitHub token expires today", "GitHub token expires tomorrow", "GitHub token expires in 5 days"]);
});

test("the templates added later are safe too, and every link in an email is a full web address", () => {
  const device = { name: NAME, ip: XSS, browser: XSS, os: XSS, when: XSS };
  const all = [
    accountCreated({ name: NAME, creatorName: NAME, role: XSS, signInUrl: URL_OK }),
    signInLinkMail({ name: NAME, url: URL_OK, validUntil: XSS }),
    emailChangeVerify({ name: NAME, url: URL_OK, expiresMinutes: 30 }),
    emailChanged({ ...device, newEmail: `a@b.cd${XSS}` }),
    feedbackNotify({ name: NAME, roleLine: XSS, rating: 5, message: XSS, adminUrl: URL_OK }),
    feedbackThanks({ name: NAME }),
    feedbackInvite({ name: NAME, note: XSS, url: URL_OK, days: 30 }),
    feedbackApproved({ name: NAME, url: URL_OK }),
    monitorAlert({ state: "down", product: XSS, monitor: NAME, message: XSS }),
    providerAlert({ state: "down", purpose: XSS, providers: [{ name: NAME, errorClass: XSS }] }),
    integrationAlert({ state: "recovered", name: NAME, failures: 3 }),
    limitAlert({ provider: NAME, model: XSS, period: "daily", metric: XSS, percent: 90 }),
    invite({ name: NAME, inviterName: NAME, role: XSS, url: URL_OK, expiresHours: 48 }),
    passwordReset({ name: NAME, url: URL_OK, expiresMinutes: 30 }),
    topicReady({ title: NAME, url: URL_OK }),
  ];
  for (const rendered of all) {
    assertSafe(rendered);
    // A mail client has no page to resolve a relative link against, and must never run a script link.
    for (const [, target] of rendered.html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/gi)) {
      assert.match(target, /^(https:\/\/|http:\/\/|mailto:)/, `link is not a full address: ${target}`);
    }
    assert.equal(/<(script|iframe|form|object|embed)\b/i.test(rendered.html), false, "markup a mail client blocks");
  }
});
