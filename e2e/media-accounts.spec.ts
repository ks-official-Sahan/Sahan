// The Accounts page (#200): a super admin sees the saved accounts and no way to reveal a credential.
// A manager (no manageMediaAccounts) gets not found.
import { E2E_ROWS } from "./data";
import { expect, test } from "./test";

import { expectAdminNotFound, STORAGE_STATE } from "./helpers";

const PATH = "/admin/media/accounts";

test.describe("super admin", () => {
  test.use({ storageState: STORAGE_STATE.owner });

  test("sees the saved accounts and no reveal control", async ({ page }) => {
    await page.goto(PATH);
    await expect(page.getByRole("heading", { name: "Accounts", level: 1 })).toBeVisible();
    for (const { name } of E2E_ROWS.mediaAccounts) await expect(page.getByRole("article", { name, exact: true })).toContainText("Not tested");
    await expect(page.getByRole("button", { name: /reveal/i })).toHaveCount(0);
  });
});

test.describe("manager", () => {
  test.use({ storageState: STORAGE_STATE.manager });

  test("does not find the page", async ({ page }) => {
    await expectAdminNotFound(page, PATH);
  });
});
