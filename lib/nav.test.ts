import assert from "node:assert/strict";
import { test } from "node:test";

import { homeHref, isCurrentPage } from "./nav";

test("a menu link is current on its page and the pages below it", () => {
  assert.equal(isCurrentPage("/updates", "/updates"), true);
  assert.equal(isCurrentPage("/updates/a-post", "/updates"), true);
  assert.equal(isCurrentPage("/updates/a-post", "/updates/"), true);
  assert.equal(isCurrentPage("/updates-old", "/updates"), false);
  assert.equal(isCurrentPage("/about", "/updates"), false);
});

test("home is current only at the root, whichever way Vercel names it", () => {
  assert.equal(isCurrentPage("/", "/"), true);
  assert.equal(isCurrentPage("/index", "/"), true);
  assert.equal(isCurrentPage("/about", "/"), false);
});

test("a link to a part of a page is never the current page", () => {
  assert.equal(isCurrentPage("/feedback", "/feedback#share"), false);
});

test("a link to a hidden part of Home goes to the page that covers it", () => {
  assert.equal(homeHref("#works", { works: true }), "#works");
  assert.equal(homeHref("#works", { works: false }), "/works");
  assert.equal(homeHref("/#faq", { faq: false }), "/contact");
  assert.equal(homeHref("/works", { works: false }), "/works");
  assert.equal(homeHref("#contact-cta", { works: false }), "#contact-cta");
});
