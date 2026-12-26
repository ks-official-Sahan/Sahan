// Chains (#140, #141): a super admin reorders the Main list by button and by keyboard, sees each move
// announced, saves with an unlock, and sees the order after a reload. Blog and chat then each take their
// own custom list: blog saves with no unlock, chat asks for the unlock, and both go back to following Main.
// A manager (no manageAi) gets not found.
import { expect, hydrating, test, type Locator, type Page } from "./test";

import { acceptConfirm, expectAdminNotFound, flipBlogSwitch, openUnlockWindow, STORAGE_STATE, submitUnlockCode } from "./helpers";

// Adds built-in models to a list until it has at least `count` rows. The e2e server has no provider keys.
async function fillList(page: Page, list: Locator, name: string, count: number) {
  const rows = list.locator("[data-row]");
  const picker = page.getByRole("combobox", { name: `Model to add to ${name}`, exact: true });
  while ((await rows.count()) < count) {
    const before = await rows.count();
    await picker.selectOption({ index: 1 });
    await page.getByRole("button", { name: `Add model to ${name}`, exact: true }).click();
    await expect(rows).toHaveCount(before + 1);
  }
}

/** The value of the first OpenRouter model that can still be added to the Main chain. */
async function openRouterModel(page: Page): Promise<string> {
  const option = page.getByRole("combobox", { name: "Model to add to Main chain", exact: true }).locator('option[value^="openrouter/"]').first();
  return (await option.getAttribute("value"))!;
}

// The review closes only when its own save succeeded; an earlier save's toast can still be on screen.
async function saveReviewed(page: Page) {
  await page.getByRole("button", { name: "Save chain", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Review", exact: true })).toBeHidden();
  await expect(page.getByText("Chains saved.").first()).toBeVisible();
}

test.describe("super admin", () => {
  test.use({ storageState: STORAGE_STATE.owner });
  // The tests share one session's unlock window and one saved configuration: run them in order.
  test.describe.configure({ mode: "serial" });

  test("moves models by button and by keyboard, announces each move, saves with an unlock, and keeps the order after a reload", async ({ page }) => {
    const secret = process.env.E2E_TOTP_SECRET;
    test.skip(!secret, "needs the run's authenticator secret");
    await page.goto("/admin/ai/chains");
    await expect(page.getByRole("heading", { name: "Chains", level: 1 })).toBeVisible();

    // The e2e server has no provider keys, so the list starts empty: built-in models can be added all the same.
    const list = page.getByRole("list", { name: "Models in order: Main chain", exact: true });
    const rows = list.locator("[data-row]");
    await fillList(page, list, "Main chain", 3);
    const count = await rows.count();
    const nameAt = async (index: number) => ((await rows.nth(index).locator('[data-action="remove"]').getAttribute("aria-label")) ?? "").replace(/^Remove /, "");
    const announced = (text: string) => page.getByRole("status").filter({ hasText: text });

    // By button: the first model goes down one place and keeps focus.
    const moved = await nameAt(0);
    await rows.nth(0).locator('[data-action="down"]').click();
    await expect(announced(`${moved} moved to position 2 of ${count}.`)).toHaveCount(1);
    await expect(rows.nth(1).locator('[data-action="down"]')).toBeFocused();

    // By keyboard, to the top: Up is disabled there, so focus goes to the row's Down button.
    await page.keyboard.press("Alt+ArrowUp");
    await expect(announced(`${moved} moved to position 1 of ${count}.`)).toHaveCount(1);
    await expect(rows.nth(0).locator('[data-action="down"]')).toBeFocused();

    // The third model moves above the second, so the order differs from the saved one.
    const thirdName = await nameAt(2);
    await rows.nth(2).locator('[data-action="up"]').press("Alt+ArrowUp");
    await expect(announced(`${thirdName} moved to position 2 of ${count}.`)).toHaveCount(1);

    // Save: the unlock, the review, then the save.
    await openUnlockWindow(page, secret!);
    await page.getByRole("button", { name: "Review and save", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Review", exact: true })).toBeVisible();
    await saveReviewed(page);

    await page.reload();
    await expect(list.locator("[data-row]").nth(1)).toContainText(thirdName);
  });

  test("blog takes its own custom list with no unlock, chat asks for the unlock, and both go back to following Main", async ({ page }) => {
    const secret = process.env.E2E_TOTP_SECRET;
    test.skip(!secret, "needs the run's authenticator secret");
    await page.goto("/admin/ai/chains");
    await expect(page.getByRole("heading", { name: "Chains", level: 1 })).toBeVisible();

    // Blog: Custom, a list of its own, saved without the window (the review says so).
    const blogUses = page.getByRole("group", { name: "Blog uses" });
    await blogUses.getByRole("radio", { name: "Custom", exact: true }).check();
    const blogList = page.getByRole("list", { name: "Models in order: Blog chain", exact: true });
    await fillList(page, blogList, "Blog chain", 1);
    await page.getByRole("button", { name: "Review and save", exact: true }).click();
    await expect(page.getByText("This needs no verification window.")).toBeVisible();
    await saveReviewed(page);

    // A fresh page, so the next edit is not reset by the refresh after the save.
    await page.reload();

    // Chat: Custom needs the window; the unlock is reused when it is still open.
    const chatUses = page.getByRole("group", { name: "Chat uses" });
    await chatUses.getByRole("radio", { name: "Custom", exact: true }).check();
    const chatList = page.getByRole("list", { name: "Models in order: Chat chain", exact: true });
    await fillList(page, chatList, "Chat chain", 1);
    await openUnlockWindow(page, secret!);
    await page.getByRole("button", { name: "Review and save", exact: true }).click();
    await expect(page.getByText("This needs the verification window.")).toBeVisible();
    await saveReviewed(page);

    // After a reload both purposes keep Custom and their lists.
    await page.reload();
    await expect(blogUses.getByRole("radio", { name: "Custom", exact: true })).toBeChecked();
    await expect(chatUses.getByRole("radio", { name: "Custom", exact: true })).toBeChecked();
    await expect(blogList.locator("[data-row]").first()).toBeVisible();

    // Back to Follow Main for both: the custom lists are kept, only the choice changes.
    await blogUses.getByRole("radio", { name: "Follow Main", exact: true }).check();
    await chatUses.getByRole("radio", { name: "Follow Main", exact: true }).check();
    await openUnlockWindow(page, secret!);
    await page.getByRole("button", { name: "Review and save", exact: true }).click();
    await saveReviewed(page);
    await page.reload();
    await expect(blogUses.getByRole("radio", { name: "Follow Main", exact: true })).toBeChecked();
    await expect(chatUses.getByRole("radio", { name: "Follow Main", exact: true })).toBeChecked();
  });

  test("chain edits stay when their save is refused because another AI setting was saved meanwhile", async ({ page, context }) => {
    test.slow();
    const secret = process.env.E2E_TOTP_SECRET;
    test.skip(!secret, "needs the run's authenticator secret");
    await page.goto("/admin/ai/chains");
    await openUnlockWindow(page, secret!);
    const list = page.getByRole("list", { name: "Models in order: Main chain", exact: true });
    const edited = (await list.locator("[data-row]").count()) + 1;
    await fillList(page, list, "Main chain", edited);

    // Another tab saves the blog switch twice: the same setup again, two versions later.
    const other = hydrating(await context.newPage());
    await flipBlogSwitch(other);
    await flipBlogSwitch(other);
    await other.close();

    // The save is refused and the page refreshes with the new version.
    await page.getByRole("button", { name: "Review and save", exact: true }).click();
    await page.getByRole("button", { name: "Save chain", exact: true }).click();
    await expect(page.getByText("Someone else changed this. Review their change first.")).toBeVisible();

    // The edit is still there, and saving it again works. Until the refresh lands a save is refused
    // again, so the loop waits for it; a dropped edit never comes back and fails the count.
    await expect(async () => {
      await expect(list.locator("[data-row]")).toHaveCount(edited);
      const review = page.getByRole("button", { name: "Review and save", exact: true });
      if (await review.isVisible()) await review.click();
      await saveReviewed(page);
    }).toPass({ timeout: 30_000 });
    await page.reload();
    await expect(list.locator("[data-row]")).toHaveCount(edited);
  });
});

// The fixtures' saved OpenRouter credential (a fake key) starts blocked for chat, because its terms may allow training.
test.describe("developer", () => {
  test.use({ storageState: STORAGE_STATE.developer });

  test("allows prompt training from a skipped model with the window locked, keeps the unsaved list, then takes it back on Providers", async ({ page }) => {
    test.slow();
    const secret = process.env.E2E_TOTP_SECRET;
    test.skip(!secret, "needs the run's authenticator secret");
    await page.goto("/admin/ai/chains");
    await expect(page.getByRole("combobox", { name: "Model to add to Main chain", exact: true })).toBeVisible();
    const lock = page.getByRole("button", { name: "Lock now" });
    if (await lock.isVisible()) {
      await lock.click();
      await expect(lock).toBeHidden();
    }

    const list = page.getByRole("list", { name: "Models in order: Main chain", exact: true });
    // One unsaved row, so the test sees that the change keeps the draft.
    await fillList(page, list, "Main chain", (await list.locator("[data-row]").count()) + 1);
    const allow = list.getByRole("button", { name: "Allow prompt training for OpenRouter", exact: true });
    if ((await allow.count()) === 0) {
      await page.getByRole("combobox", { name: "Model to add to Main chain", exact: true }).selectOption(await openRouterModel(page));
      await page.getByRole("button", { name: "Add model to Main chain", exact: true }).click();
    }
    const row = list.locator("[data-row]").filter({ has: page.locator("p", { hasText: /^OpenRouter$/ }) }).first();
    await expect(row).toContainText("Chat: Prompt training is not allowed");
    const count = await list.locator("[data-row]").count();

    await allow.first().click();
    await acceptConfirm(page);
    await submitUnlockCode(page, secret!);
    await expect(page.getByText("Prompt training saved.")).toBeVisible();
    await expect(row).not.toContainText("Prompt training is not allowed");
    await expect(list.locator("[data-row]")).toHaveCount(count);

    // Back to Not decided, from the Providers list.
    await page.goto("/admin/ai/providers");
    const training = page.getByRole("combobox", { name: "Prompt training for OpenRouter", exact: true });
    await expect(training).toHaveValue("allowed");
    await training.selectOption("environment");
    await acceptConfirm(page);
    await expect(page.getByText("Prompt training saved.")).toBeVisible();
    await expect(training).toHaveValue("environment");
    await expect(training).toBeEnabled();
  });
});

test.describe("manager", () => {
  test.use({ storageState: STORAGE_STATE.manager });

  test("a manager without the AI permission gets not found", async ({ page }) => {
    await expectAdminNotFound(page, "/admin/ai/chains");
  });
});
