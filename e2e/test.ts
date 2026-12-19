import { test as base, type Page } from "@playwright/test";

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
  page: async ({ page }, provide) => provide(hydrating(page)),
});
