// Main chain (#140): a super admin reorders by button and by keyboard, sees each move announced, saves
// with an unlock, and sees the order after a reload. A manager (no manageAi) gets not found. Written
// for the run against a serving build; not run as part of this ticket.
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

    const list = page.getByRole("list", { name: "Models in order" });
    const rows = list.locator("[data-row]");
    const count = await rows.count();
    test.skip(count < 2, "needs at least two models in the chain");
    const firstName = await rows.nth(0).locator('[data-action="down"]').getAttribute("aria-label");
    const moved = (firstName ?? "").replace(/^Move /, "").replace(/ down$/, "");

    // By button: the first model goes down one place.
    await rows.nth(0).getByRole("button", { name: `Move ${moved} down`, exact: true }).click();
    await expect(page.getByRole("status")).toHaveText(`${moved} moved to position 2 of ${count}.`);
    await expect(rows.nth(1).getByRole("button", { name: `Move ${moved} down`, exact: true })).toBeFocused();

    // By keyboard: Alt+ArrowUp on the third row moves it above the second. The order now differs from the saved one.
    const third = await rows.nth(2).locator('[data-action="up"]').getAttribute("aria-label");
    const thirdName = (third ?? "").replace(/^Move /, "").replace(/ up$/, "");
    await rows.nth(2).getByRole("button", { name: `Move ${thirdName} up`, exact: true }).press("Alt+ArrowUp");
    await expect(page.getByRole("status")).toHaveText(`${thirdName} moved to position 2 of ${count}.`);

    // Save: review, then the unlock dialog, then the save. The review lists the paid models that would start.
    await page.getByRole("button", { name: "Review and save", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Review", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Save chain", exact: true }).click();
    const code = page.getByRole("textbox", { name: "Authenticator code" });
    if (await code.isVisible()) await code.fill(totpAt(secret!, Date.now() + 30_000));
    await expect(page.getByRole("status").filter({ hasText: "Main chain saved." })).toBeVisible();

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
