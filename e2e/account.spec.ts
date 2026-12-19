import { expect, test, type Locator, type Page } from "./test";

import { E2E_USERS } from "./data";
import { STORAGE_STATE, waitForHydration } from "./helpers";

// The owner's own account page (SUPER_ADMIN). Changes are reversible: the bio is
// restored to empty at the end. The password is never changed here: the only
// password submit uses mismatched values, which the server rejects before it
// checks the current password or writes anything.

const runId = () => `e2e-${test.info().workerIndex}-${Date.now().toString(36)}`;

test.use({ storageState: STORAGE_STATE.owner });

/** Waits until React has hydrated the page. Input typed before that can be reset by hydration. */
/** Clicks Save profile until its success toast shows. Retries: a click before hydration is lost. Saving the same value twice is harmless. */
async function saveProfile(page: Page, profile: Locator) {
  await expect(async () => {
    await profile.getByRole("button", { name: "Save profile", exact: true }).click();
    await expect(page.getByRole("region", { name: "Notifications" }).getByText("Profile saved.")).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 20_000 });
}

test.describe("account (owner)", () => {
  test("profile bio saves, persists on reload, then clears", async ({ page }) => {
    const bio = `E2E bio ${runId()}`;
    const profile = page.locator("section", { has: page.getByRole("button", { name: "Save profile", exact: true }) });

    await page.goto("/admin/account");
    await waitForHydration(page);
    await profile.getByLabel("Bio", { exact: true }).fill(bio);
    await saveProfile(page, profile);

    // Checked after a reload, not the toast: the server render is the stored value.
    await expect(async () => {
      await page.goto("/admin/account");
      await expect(page.getByLabel("Bio", { exact: true })).toHaveValue(bio, { timeout: 2_000 });
    }).toPass({ timeout: 15_000 });

    // Clear it again, so the fixture owner ends as it started.
    await waitForHydration(page);
    await profile.getByLabel("Bio", { exact: true }).fill("");
    await saveProfile(page, profile);
    await expect(async () => {
      await page.goto("/admin/account");
      await expect(page.getByLabel("Bio", { exact: true })).toHaveValue("", { timeout: 2_000 });
    }).toPass({ timeout: 15_000 });
  });

  test("password change rejects mismatched new passwords", async ({ page }) => {
    await page.goto("/admin/account");
    const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Change password", exact: true }) });

    await form.getByLabel("Current password", { exact: true }).fill("not-the-password-0");
    await form.getByLabel("New password", { exact: true }).fill("E2e-mismatch-first-1");
    await form.getByLabel("Repeat the new password", { exact: true }).fill("E2e-mismatch-second-2");
    await form.getByRole("button", { name: "Change password", exact: true }).click();

    await expect(form.getByText("Does not match.")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("region", { name: "Notifications" }).getByText("The two new passwords differ.")).toBeVisible({ timeout: 15_000 });
  });

  test("new password field describes the first unmet policy rule as it is typed", async ({ page }) => {
    await page.goto("/admin/account");
    await waitForHydration(page);
    const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Change password", exact: true }) });
    const next = form.getByLabel("New password", { exact: true });

    // Empty: the static policy hint. The meter text is the field's description, so a screen reader hears it too.
    await expect(next).toHaveAccessibleDescription(/At least 12 characters/);
    await next.fill("short");
    await expect(next).toHaveAccessibleDescription("Use at least 12 characters.");
    await next.fill("alllowercaseletters");
    await expect(next).toHaveAccessibleDescription(/Mix at least three of/);
    await next.fill("Meter-check-E2e-42");
    await expect(next).toHaveAccessibleDescription("Meets the password policy.");
    // Nothing was submitted: the meter is client-side feedback only.
  });

  test("email change refuses your own address and one another account uses", async ({ page }) => {
    await page.goto("/admin/account");
    const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Send confirmation link", exact: true }) });
    const submit = async (address: string) => {
      await form.getByLabel("New email", { exact: true }).fill(address);
      await form.getByLabel("Current password", { exact: true }).fill(process.env.E2E_PASSWORD ?? "");
      await form.getByRole("button", { name: "Send confirmation link", exact: true }).click();
    };
    await submit(E2E_USERS.owner.email);
    await expect(form.getByText("Already your address.")).toBeVisible();
    await submit(E2E_USERS.editor.email);
    await expect(form.getByText("Already in use.")).toBeVisible();
  });

  test("account lists this device among the sessions", async ({ page }) => {
    await page.goto("/admin/account");
    const sessions = page.locator("section", { has: page.getByRole("heading", { name: "Your sessions", exact: true }) });
    await expect(sessions.getByText("This device", { exact: true })).toBeVisible();
  });

  test("sessions screen lists at least one session", async ({ page }) => {
    await page.goto("/admin/sessions");
    // Read only: no session is ended here. The owner's own session always exists.
    await expect(page.getByRole("checkbox", { name: /^Select the session of / }).first()).toBeVisible();
  });
});
