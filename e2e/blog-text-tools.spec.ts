import type { Page } from "@playwright/test";

import { STORAGE_STATE } from "./helpers";
import { expect, test } from "./test";

// AI tools for selected text (#158). The route is stubbed in the browser: no
// provider is ever called. The fixtures' saved credential makes one configured.

test.use({ storageState: STORAGE_STATE.owner });

const ROUTE = "**/api/admin/ai/tools/text";

/** A new post with one line of body text, all of it selected from the keyboard. */
async function writeAndSelect(page: Page, text: string) {
  await page.goto("/admin/blog/new");
  const body = page.getByRole("textbox", { name: "Post body" });
  await body.click();
  await page.keyboard.type(text);
  await page.keyboard.press("ControlOrMeta+a");
  return body;
}

const tools = (page: Page) => page.getByRole("group", { name: "AI tools for selected text" });
const suggestion = (page: Page) => page.getByRole("group", { name: "Suggestion", exact: true });

test("by keyboard: nothing changes until Accept, and one undo brings the original back", async ({ page }) => {
  let sent: { tool?: string; tone?: string; html?: string } = {};
  await page.route(ROUTE, async (route) => {
    sent = route.request().postDataJSON();
    await route.fulfill({ json: { ok: true, html: "<strong>Better</strong> words", provider: "stub" } });
  });
  const body = await writeAndSelect(page, "Some words");

  await page.keyboard.press("Tab");
  const picker = tools(page).getByLabel("Improve selected text");
  await expect(picker).toBeFocused();
  await picker.selectOption("Casual");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");

  await expect(suggestion(page)).toBeFocused();
  await expect(tools(page).getByRole("status")).toHaveText("Suggestion ready. Nothing changes until you accept it.");
  expect(sent).toMatchObject({ tool: "tone", tone: "Casual", html: "Some words" });
  await expect(suggestion(page).getByRole("region", { name: "Original" })).toContainText("Some words");
  await expect(suggestion(page).getByRole("region", { name: "Suggestion" })).toContainText("Better words");
  await expect(body).toHaveText("Some words");

  await page.keyboard.press("Tab");
  await expect(suggestion(page).getByRole("button", { name: "Accept" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(body).toHaveText("Better words");
  await expect(body.locator("strong")).toHaveText("Better");
  await expect(body).toBeFocused();
  await expect(tools(page).getByRole("status")).toContainText("Suggestion applied.");

  await page.keyboard.press("ControlOrMeta+z");
  await expect(body).toHaveText("Some words");
});

test("a suggestion for text that has changed is not applied", async ({ page }) => {
  await page.route(ROUTE, (route) => route.fulfill({ json: { ok: true, html: "Better words", provider: "stub" } }));
  const body = await writeAndSelect(page, "Some words");
  await tools(page).getByRole("button", { name: "Suggest" }).click();
  await expect(suggestion(page)).toBeVisible();

  await body.click();
  // Not Home: on a Mac it scrolls and leaves the caret where it is.
  await expect(async () => {
    for (const key of ["ControlOrMeta+a", "ArrowLeft", "ArrowRight"]) {
      await page.keyboard.press(key);
      // The editor hears of a moved caret one event later, and can put the old selection back before that.
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    }
    const caret = await page.evaluate(() => [getSelection()?.isCollapsed, getSelection()?.anchorOffset]);
    expect(caret).toEqual([true, 1]);
  }).toPass({ timeout: 10_000 });
  await page.keyboard.type("X");
  await suggestion(page).getByRole("button", { name: "Accept" }).click();

  await expect(body).toHaveText("SXome words");
  await expect(tools(page).getByRole("status")).toContainText("was not applied");
});

test("Cancel, Discard and an empty selection leave the post alone", async ({ page }) => {
  let hold = true;
  await page.route(ROUTE, async (route) => {
    if (!hold) await route.fulfill({ json: { ok: true, html: "Better words", provider: "stub" } });
  });
  const body = await writeAndSelect(page, "Some words");
  const suggest = tools(page).getByRole("button", { name: "Suggest" });

  const cancelled = page.waitForEvent("requestfailed", (request) => request.url().endsWith("/api/admin/ai/tools/text"));
  await suggest.click();
  await tools(page).getByRole("button", { name: "Cancel" }).click();
  await cancelled;
  await expect(tools(page).getByRole("status")).toHaveText("Cancelled. Nothing changed.");
  await expect(suggest).toBeFocused();

  hold = false;
  await suggest.click();
  await suggestion(page).getByRole("button", { name: "Discard" }).click();
  await expect(suggestion(page)).toHaveCount(0);
  await expect(body).toBeFocused();
  await expect(body).toHaveText("Some words");

  await page.keyboard.press("ArrowRight");
  await suggest.click();
  await expect(tools(page).getByRole("status")).toContainText("Select some text");
});

test("the Markdown view says where the tools are", async ({ page }) => {
  await page.goto("/admin/blog/new");
  await page.getByRole("group", { name: "Body format" }).getByRole("button", { name: "markdown" }).click();
  await expect(page.getByText("The AI tools for selected text work in the Visual editor.")).toBeVisible();
  await expect(tools(page)).toHaveCount(0);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

  test("the tools stay on screen and work by touch", async ({ page }) => {
    await page.route(ROUTE, (route) => route.fulfill({ json: { ok: true, html: "Better words", provider: "stub" } }));
    const body = await writeAndSelect(page, "Some words");
    const suggest = tools(page).getByRole("button", { name: "Suggest" });
    await expect(suggest).toBeInViewport();
    await suggest.tap();
    const accept = suggestion(page).getByRole("button", { name: "Accept" });
    await expect(accept).toBeInViewport();
    await accept.tap();
    await expect(body).toHaveText("Better words");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});
