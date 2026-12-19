import assert from "node:assert/strict";
import { test } from "node:test";

import { profileSection } from "./knowledge";
import type { ChatSite } from "./types";

const site = {
  entity: "owner",
  author: "sahan",
  authorFullName: "Sahan Example",
  role: "Engineer",
  company: "Acme",
  location: "Dubai",
  tagline: "Builds things",
  email: "hi@example.com",
  phoneDisplay: "+971 50 000 0000",
  description: "Overview",
} as unknown as ChatSite;

// Regression 8d72150: a business site's profile is labelled as a business ("Name"), not an owner.
test("profileSection labels a business site as a business, not an owner", () => {
  const business = profileSection({ ...site, entity: "business" } as ChatSite);
  assert.match(business, /^### Business Profile/);
  assert.match(business, /- \*\*Name:\*\* Sahan Example \(sahan\)/);
  assert.doesNotMatch(business, /Owner Profile|Full Name/);

  const owner = profileSection(site);
  assert.match(owner, /^### Owner Profile/);
  assert.match(owner, /- \*\*Full Name:\*\* Sahan Example/);
});
