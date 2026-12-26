// The Upload chain page (#201): a super admin orders the Main upload chain with the buttons, sees each
// move announced, saves with an unlock and finds the order after a reload; a type takes its own list and
// goes back to the Main upload chain. A manager (no manageMediaAccounts) gets not found.
import { E2E_ROWS } from "./data";
import { expect, test, type Page } from "./test";

import { expectAdminNotFound, openUnlockWindow, STORAGE_STATE } from "./helpers";

const PATH = "/admin/media/chain";
const [one, two] = E2E_ROWS.mediaAccounts;

const listOf = (page: Page, name: string) => page.getByRole("list", { name: `Accounts in order: ${name}`, exact: true });

async function save(page: Page, name: string) {
  const button = page.getByRole("button", { name: `Save ${name}`, exact: true });
  await button.click();
  await expect(button).toBeHidden();
}

test.describe("super admin", () => {
  test.use({ storageState: STORAGE_STATE.owner });
  test.describe.configure({ mode: "serial" });

  test("orders the Main upload chain with the buttons and keeps the order", async ({ page }) => {
    const secret = process.env.E2E_TOTP_SECRET;
    test.skip(!secret, "needs the run's authenticator secret");
    // The unlock is for the session, so it can be opened on the page that shows its bar.
    await page.goto("/admin/ai/chains");
    await openUnlockWindow(page, secret!);

    await page.goto(PATH);
    await expect(page.getByRole("heading", { name: "Upload chain", level: 1 })).toBeVisible();
    const rows = listOf(page, "Main upload chain").locator("[data-row]");
    await expect(rows).toHaveCount(2);
    // Neither account was tested, and the page says so.
    await expect(rows.nth(0)).toContainText("it has not passed its connection test");

    // Whichever is second goes first, by keyboard. A retry starts from the saved order.
    const second = (await rows.nth(1).getAttribute("data-row")) === one.id ? one : two;
    await rows.nth(1).getByRole("button", { name: `Move ${second.name} up`, exact: true }).press("Enter");
    await expect(page.getByRole("status").filter({ hasText: `${second.name} moved to position 1 of 2.` })).toHaveCount(1);
    // Up is disabled at the top, so focus goes to the row's Down button.
    await expect(rows.nth(0).getByRole("button", { name: `Move ${second.name} down`, exact: true })).toBeFocused();
    await save(page, "Main upload chain");

    await page.reload();
    await expect(rows.nth(0)).toHaveAttribute("data-row", second.id);
  });

  test("a type takes its own list, then follows the Main upload chain again", async ({ page }) => {
    test.skip(!process.env.E2E_TOTP_SECRET, "needs the run's authenticator secret");
    await page.goto(PATH);
    const videos = page.getByRole("group", { name: "Videos go to" });
    await videos.getByRole("radio", { name: "Its own list" }).check();
    const list = listOf(page, "Videos chain");
    await list.getByRole("button", { name: `Remove ${two.name}`, exact: true }).click();
    await expect(list.locator("[data-row]")).toHaveCount(1);
    await save(page, "Videos chain");
    await page.reload();
    await expect(list.locator("[data-row]")).toHaveCount(1);

    await videos.getByRole("radio", { name: "Follows the Main upload chain" }).check();
    await save(page, "Videos chain");
    await page.reload();
    await expect(videos.getByRole("radio", { name: "Follows the Main upload chain" })).toBeChecked();
  });
});

test.describe("manager", () => {
  test.use({ storageState: STORAGE_STATE.manager });

  test("does not find the page", async ({ page }) => {
    await expectAdminNotFound(page, PATH);
  });
});
