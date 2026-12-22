// Strict limits for Voyage (ticket #152): a developer changes its all-time total after the MFA window,
// cannot clear it, and enters tokens used elsewhere; a super admin sees the same values read-only.
// Written for the e2e run; not run in this change. Uses one unlock per file (a code works once).
import { expect, test } from "./test";

import { totpAt } from "../packages/auth-kit/src/mfa/totp";

import { STORAGE_STATE } from "./helpers";

const ALL_TIME = "All time";

test.describe("developer", () => {
  test.use({ storageState: STORAGE_STATE.developer });
  test.describe.configure({ mode: "serial" });

  test("changes Voyage's total, cannot clear it, and enters tokens used elsewhere", async ({ page }) => {
    const secret = process.env.E2E_TOTP_SECRET;
    test.skip(!secret, "needs the run's authenticator secret");

    await page.goto("/admin/ai/providers/voyage");
    await expect(page.getByRole("heading", { name: "Voyage", level: 1 })).toBeVisible();
    await expect(page.getByText("These limits stop requests before they are sent.")).toBeVisible();

    // The window may be open already; otherwise check once with the authenticator.
    const unlock = page.getByRole("button", { name: "Unlock with a check" });
    if (await unlock.isVisible()) {
      await unlock.click();
      await page.getByRole("textbox", { name: "Authenticator code" }).fill(totpAt(secret!, Date.now() + 30_000));
    }
    await expect(page.getByRole("timer")).toBeVisible();

    const total = page.getByRole("group", { name: ALL_TIME, exact: true });
    const totalTokens = total.getByLabel("Tokens", { exact: true });

    // Clearing the total is refused, and nothing is saved.
    await totalTokens.fill("");
    page.once("dialog", (dialog) => void dialog.accept());
    await page.getByRole("button", { name: "Save strict limits" }).click();
    await expect(page.getByRole("status")).toContainText("Voyage needs an all-time token limit. It cannot be removed.");

    // A total within the allowance, with tokens used elsewhere, is saved.
    await totalTokens.fill("150000000");
    await page.getByRole("textbox", { name: "Tokens already used elsewhere on this account", exact: false }).fill("2000000");
    page.once("dialog", (dialog) => void dialog.accept());
    await page.getByRole("button", { name: "Save strict limits" }).click();
    await expect(page.getByText("Strict limits saved for Voyage.")).toBeVisible();
    await page.reload();
    await expect(page.getByRole("group", { name: ALL_TIME, exact: true }).getByLabel("Tokens", { exact: true })).toHaveValue("150000000");
  });
});

test.describe("super admin", () => {
  test.use({ storageState: STORAGE_STATE.owner });

  test("sees Voyage's strict limits read-only", async ({ page }) => {
    await page.goto("/admin/ai/providers/voyage");
    await expect(page.getByRole("heading", { name: "Voyage", level: 1 })).toBeVisible();
    await expect(page.getByText("Only a developer can change strict limits.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Save strict limits" })).toHaveCount(0);
    await expect(page.getByRole("group", { name: ALL_TIME, exact: true }).getByLabel("Tokens", { exact: true })).toBeDisabled();
  });
});
