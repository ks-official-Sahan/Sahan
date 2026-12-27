// Moving files between Media accounts (#208, #209). The e2e accounts reach no real storage, so the move
// itself is covered by lib/media/move/move.db.test.ts; here are the screens around it: the list, one
// move with its failed and moved files, the start panel's refusal and the Library's selection.
import { E2E_ROWS } from "./data";
import { expect, test } from "./test";

import { expectAdminNotFound, STORAGE_STATE } from "./helpers";

const PATH = "/admin/media/moves";
const { mediaMove: move, mediaAccounts } = E2E_ROWS;
const [one, two] = mediaAccounts;

test.describe("super admin", () => {
  test.use({ storageState: STORAGE_STATE.owner });

  test("opens a move and sees what failed, why, and what can be put back", async ({ page }) => {
    await page.goto(PATH);
    await page.getByRole("link", { name: `${one.name} to ${two.name}`, exact: true }).click();
    await expect(page.getByRole("heading", { name: `${one.name} to ${two.name}`, level: 1 })).toBeVisible();
    await expect(page.getByText("1 of 2 files moved, 1 failed", { exact: true })).toBeVisible();
    await expect(page.getByRole("listitem").filter({ hasText: move.failed })).toContainText(move.reason);
    await expect(page.getByRole("button", { name: `Put back ${move.moved}`, exact: true })).toBeVisible();
    for (const name of ["Resume", "Try failed files again", "Cancel move"]) await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
  });

  test("emptying an account cannot start when the other account takes no files", async ({ page }) => {
    await page.goto("/admin/media/accounts");
    await page.getByRole("button", { name: `Empty account: ${one.name}`, exact: true }).click();
    const panel = page.getByRole("region", { name: `Empty ${one.name}`, exact: true });
    await expect(panel).toContainText("The account becomes read-only at the start");
    await panel.getByRole("textbox", { name: "Move to" }).click();
    await expect(page.getByRole("option", { name: one.name, exact: true })).toHaveCount(0);
    await page.getByRole("option", { name: two.name, exact: true }).click();
    await expect(panel).toContainText("takes no new files");
    await expect(panel.getByRole("button", { name: "Start moving" })).toBeDisabled();
  });

  test("selects files in the Library", async ({ page }) => {
    await page.goto(`/admin/media/library?q=${encodeURIComponent(E2E_ROWS.storedMedia.title)}`);
    await page.getByRole("button", { name: "Select files to move" }).click();
    await expect(page.getByRole("button", { name: "Move to account" })).toBeDisabled();
    await page.getByRole("checkbox", { name: `Select ${E2E_ROWS.storedMedia.title}`, exact: true }).check();
    await expect(page.getByText("1 file selected")).toBeVisible();
    await page.getByRole("button", { name: "Move to account" }).click();
    await expect(page.getByRole("region", { name: "Move 1 file", exact: true })).toBeVisible();
  });
});

test.describe("manager", () => {
  test.use({ storageState: STORAGE_STATE.manager });

  test("does not find the pages, nor the selection in the Library", async ({ page }) => {
    await expectAdminNotFound(page, PATH);
    await expectAdminNotFound(page, `${PATH}/${move.id}`);
    await page.goto("/admin/media/library");
    await expect(page.getByRole("heading", { name: "Library", level: 1 })).toBeVisible();
    await expect(page.getByRole("button", { name: "Select files to move" })).toHaveCount(0);
  });
});
