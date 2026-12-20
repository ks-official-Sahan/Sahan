import assert from "node:assert/strict";
import { test } from "node:test";

import { CONSENT_MAX_AGE, consentCookie, readConsent } from "./consent";

test("reads the stored choice among other cookies", () => {
  assert.equal(readConsent("a=1; sahan_consent=granted; b=2"), "granted");
  assert.equal(readConsent("sahan_consent=denied"), "denied");
});

test("no cookie, or an unknown value, means not asked yet", () => {
  assert.equal(readConsent(""), null);
  assert.equal(readConsent("other_sahan_consent=granted"), null);
  assert.equal(readConsent("sahan_consent=yes"), null);
});

test("an accept lasts 12 months and a decline 12 hours", () => {
  assert.equal(CONSENT_MAX_AGE.granted, 31_536_000);
  assert.equal(CONSENT_MAX_AGE.denied, 43_200);
  assert.match(consentCookie("granted", true), /^sahan_consent=granted; Max-Age=31536000; Path=\/; SameSite=Lax; Secure$/);
  assert.doesNotMatch(consentCookie("denied", false), /Secure/);
});
