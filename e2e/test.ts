import { randomInt } from "node:crypto";

import { test as base, type Page } from "@playwright/test";

import { CONSENT_COOKIE } from "../lib/consent";
import { waitForHydratedPage } from "./helpers";

export { expect, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";

/**
 * Makes `page.goto` and `page.reload` resolve only once the page is hydrated
 * (waitForHydratedPage), so a spec never races React for its first interaction.
 * The `page` fixture already has it; wrap pages from `context.newPage()` too.
 */
export function hydrating(page: Page): Page {
  const goto = page.goto.bind(page);
  const reload = page.reload.bind(page);
  page.goto = async (...args) => {
    const response = await goto(...args);
    await waitForHydratedPage(page);
    return response;
  };
  page.reload = async (...args) => {
    const response = await reload(...args);
    await waitForHydratedPage(page);
    return response;
  };
  return page;
}

/** The suite's `test`. Import `test`/`expect` from here, not "@playwright/test". */
export const test = base.extend({
  // One visitor address per test, as the proxy in front of the site would send it (TRUSTED_PROXY_HOPS=1 in
  // scripts/e2e-local.mjs): each test gets its own sign-in and unlock limits. 198.18.0.0/15 is reserved for tests.
  extraHTTPHeaders: async ({}, provide) => provide({ "x-forwarded-for": `198.18.${randomInt(256)}.${randomInt(1, 255)}` }),
  // A stored choice keeps the cookie banner from covering other specs' clicks.
  // e2e/consent.spec.ts clears it to test the banner itself.
  context: async ({ context, baseURL }, provide) => {
    await context.addCookies([{ name: CONSENT_COOKIE, value: "denied", url: baseURL ?? "http://localhost:3100" }]);
    await provide(context);
  },
  page: async ({ page }, provide) => provide(hydrating(page)),
});
