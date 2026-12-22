// History, compare and restore (ticket #145). A super admin flips the blog AI switch twice (two saves, no
// window needed to save it), compares the two versions, then restores the first one with an unlock and the
// typed text, and sees a new version. A manager gets not found. Each run flips relative to what is saved and
// restores relative to what is seen, so a run that failed midway leaves nothing that breaks the next one.
// The e2e server has no provider keys; nothing here calls a provider.
import { expect, test, type Page } from "./test";

import { totpAt } from "../packages/auth-kit/src/mfa/totp";

import { expectAdminNotFound, STORAGE_STATE } from "./helpers";

const TABLE = "Saved versions of the AI setup, newest first";

// One code use per 30 s window: unlock only when the window is not open (the owner's session keeps it 30 min).
async function unlockIfNeeded(page: Page, secret: string) {
  const unlock = page.getByRole("button", { name: "Unlock with a check" });
  if (!(await unlock.isVisible())) return;
  await unlock.click();
  await page.getByRole("textbox", { name: "Authenticator code", exact: true }).fill(totpAt(secret, Date.now() + 30_000));
  await expect(page.getByRole("timer")).toBeVisible();
}

/** The newest version number in the history list (the first row). */
async function newestVersion(page: Page): Promise<number> {
  await page.goto("/admin/ai/history");
  const first = page.getByRole("table", { name: TABLE, exact: true }).locator("tbody tr").first();
  return Number((await first.locator("span").first().innerText()).trim());
}

/** Flips the blog AI switch and saves it (the browser asks to confirm; accepted). */
async function flipBlogSwitch(page: Page) {
  await page.goto("/admin/ai/blog");
  const box = page.getByLabel("Blog AI assistant is on", { exact: true });
  const before = await box.isChecked();
  await box.setChecked(!before);
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Save switch", exact: true }).click();
  await page.reload();
  await expect(page.getByLabel("Blog AI assistant is on", { exact: true })).toBeChecked({ checked: !before });
}

test.describe("super admin", () => {
  test.use({ storageState: STORAGE_STATE.owner });
  // The tests share one session's unlock window and the saved versions: run them in order.
  test.describe.configure({ mode: "serial" });

  test("saves twice, compares, then restores an earlier version with an unlock and the typed text, and sees a new version", async ({ page }) => {
    const secret = process.env.E2E_TOTP_SECRET;
    test.skip(!secret, "needs the run's authenticator secret");

    await flipBlogSwitch(page);
    const first = await newestVersion(page);
    await flipBlogSwitch(page);
    const second = await newestVersion(page);
    expect(second).toBeGreaterThan(first);

    // Compare: the blog AI switch differs between the two versions.
    await page.goto(`/admin/ai/history?a=${first}&b=${second}`);
    const diff = page.getByRole("table", { name: `Differences between version ${first} and version ${second}`, exact: true });
    await expect(diff).toContainText("Blog AI");

    // Restore the first version: the preview shows the change first, then the unlock, then the typed text.
    await page.goto(`/admin/ai/history?restore=${first}`);
    await expect(page.getByRole("heading", { name: `Restore version ${first}`, exact: true })).toBeVisible();
    const confirm = page.getByRole("button", { name: `Restore version ${first}`, exact: true });
    await expect(confirm).toBeDisabled();
    await unlockIfNeeded(page, secret!);
    await page.getByLabel(`Type restore version ${first} to confirm`, { exact: true }).fill(`restore version ${first}`);
    await expect(confirm).toBeEnabled();
    await confirm.click();

    // A new version, listed as a restore, and the history shows it at the top.
    await expect(page).toHaveURL(/\/admin\/ai\/history$/);
    const restored = await newestVersion(page);
    expect(restored).toBeGreaterThan(second);
    await expect(page.getByRole("table", { name: TABLE, exact: true }).locator("tbody tr").first()).toContainText("Restored an earlier version");
  });
});

test.describe("manager", () => {
  test.use({ storageState: STORAGE_STATE.manager });

  test("a manager without the AI permission gets not found", async ({ page }) => {
    await expectAdminNotFound(page, "/admin/ai/history");
  });
});
