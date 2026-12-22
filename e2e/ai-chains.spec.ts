// Main chain (#140): a super admin reorders by button and by keyboard, sees each move announced, saves
// with an unlock, and sees the order after a reload. A manager (no manageAi) gets not found.
import { expect, test } from "./test";

import { totpAt } from "../packages/auth-kit/src/mfa/totp";

import { expectAdminNotFound, STORAGE_STATE } from "./helpers";

test.describe("super admin", () => {
  test.use({ storageState: STORAGE_STATE.owner });

  test("moves models by button and by keyboard, announces each move, saves with an unlock, and keeps the order after a reload", async ({ page }) => {
    const secret = process.env.E2E_TOTP_SECRET;
    test.skip(!secret, "needs the run's authenticator secret");
    await page.goto("/admin/ai/chains");
    await expect(page.getByRole("heading", { name: "Chains", level: 1 })).toBeVisible();

    // The e2e server has no provider keys, so the list starts empty: built-in models can be added all the same.
    const list = page.getByRole("list", { name: "Models in order" });
    const rows = list.locator("[data-row]");
    const picker = page.getByLabel("Model to add");
    while ((await rows.count()) < 3) {
      const before = await rows.count();
      await picker.selectOption({ index: 1 });
      await page.getByRole("button", { name: "Add model", exact: true }).click();
      await expect(rows).toHaveCount(before + 1);
    }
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
    const unlock = page.getByRole("button", { name: "Unlock with a check" });
    if (await unlock.isVisible()) {
      await unlock.click();
      // The page has two unlock dialogs (the panel's and the editor's); only the open one has a dialog role.
      await page.getByRole("dialog").getByLabel("Authenticator code").fill(totpAt(secret!, Date.now() + 30_000));
    }
    await expect(page.getByRole("timer")).toBeVisible();
    await page.getByRole("button", { name: "Review and save", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Review", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Save chain", exact: true }).click();
    await expect(page.getByText("Main chain saved.").first()).toBeVisible();

    await page.reload();
    await expect(list.locator("[data-row]").nth(1)).toContainText(thirdName);
  });
});

test.describe("manager", () => {
  test.use({ storageState: STORAGE_STATE.manager });

  test("a manager without the AI permission gets not found", async ({ page }) => {
    await expectAdminNotFound(page, "/admin/ai/chains");
  });
});
