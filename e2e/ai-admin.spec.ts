// AI section of the admin menu, per role, the AI overview (#132) and the Activity log (#133). #146 and #147 extend this file.
import { expect, test } from "./test";

import { totpAt } from "../packages/auth-kit/src/mfa/totp";

import { expectAdminNotFound, STORAGE_STATE } from "./helpers";

test.describe("super admin", () => {
  test.use({ storageState: STORAGE_STATE.owner });

  test("sees the AI group with Overview and Chatbot; Overview is marked only on its own page", async ({ page }) => {
    await page.goto("/admin/ai");
    await expect(page.getByRole("heading", { name: "AI overview", exact: true })).toBeVisible();
    await expect(page.locator('a[href="/admin/ai"]').first()).toHaveAttribute("aria-current", "page");

    await page.goto("/admin/chatbot");
    await expect(page.locator('a[href="/admin/ai"]').first()).not.toHaveAttribute("aria-current", "page");
    await expect(page.locator('a[href="/admin/chatbot"]').first()).toBeVisible();
  });

  test("Blog writer and Chatbot settings are in the AI group and open their pages", async ({ page }) => {
    await page.goto("/admin/ai/blog");
    await expect(page.getByRole("heading", { name: "Blog writer", level: 1 })).toBeVisible();
    await expect(page.locator('a[href="/admin/ai/blog"]').first()).toHaveAttribute("aria-current", "page");

    await page.goto("/admin/chatbot/settings");
    await expect(page.getByRole("heading", { name: "Chatbot settings", level: 1 })).toBeVisible();
    await expect(page.locator('a[href="/admin/chatbot/settings"]').first()).toBeVisible();
  });

  test("Activity is in the AI group and its filters take only known values", async ({ page }) => {
    await page.goto("/admin/ai/activity");
    await expect(page.getByRole("heading", { name: "AI activity", exact: true })).toBeVisible();
    await expect(page.locator('a[href="/admin/ai/activity"]').first()).toHaveAttribute("aria-current", "page");
    await expect(page.locator('a[href="/admin/ai"]').first()).not.toHaveAttribute("aria-current", "page");

    // An unknown purpose and a malformed provider are dropped, not sent to the database: the page still renders.
    await page.goto("/admin/ai/activity?purpose=admin&provider=x%20y&before=bad");
    await expect(page.getByRole("heading", { name: "AI activity", exact: true })).toBeVisible();
    await expect(page.getByLabel("Purpose", { exact: true })).toHaveValue("");
    await expect(page.getByLabel("Provider", { exact: true })).toHaveValue("");

    await page.goto("/admin/ai/activity?purpose=chat&result=failed");
    await expect(page.getByLabel("Purpose", { exact: true })).toHaveValue("chat");
    await expect(page.getByLabel("Result", { exact: true })).toHaveValue("failed");
  });

  test("an authenticator check opens the window, a provider switched off stays off after a reload, and Lock now ends the window", async ({ page }) => {
    const secret = process.env.E2E_TOTP_SECRET;
    test.skip(!secret, "needs the run's authenticator secret");
    await page.goto("/admin/ai");
    await page.getByRole("button", { name: "Unlock with a check" }).click();
    // The next 30 s window: the sign-in at setup may already have used this one.
    await page.getByLabel("Authenticator code").fill(totpAt(secret!, Date.now() + 30_000));
    await expect(page.getByRole("timer")).toBeVisible();
    // Same window: a one-time code works once, so one test covers unlocking and switching.
    await page.goto("/admin/ai/providers");
    const toggle = page.getByRole("switch", { name: "Groq", exact: true });
    await expect(toggle).toBeChecked();
    page.once("dialog", (dialog) => void dialog.accept());
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await page.reload();
    await expect(toggle).not.toBeChecked();
    page.once("dialog", (dialog) => void dialog.accept());
    await toggle.click();
    await expect(toggle).toBeChecked();

    await page.getByRole("button", { name: "Lock now" }).click();
    await expect(page.getByText("Locked. Confirm to change these settings.")).toBeVisible();
  });
});

// The developer fixture gets a passkey for this test and loses it again at the end.
test.describe("developer with an authenticator app and a passkey", () => {
  test.use({ storageState: STORAGE_STATE.developer });

  test("a passkey without a fingerprint, face or PIN is refused, a code still works after it, and a verified passkey unlocks", async ({ page }) => {
    test.slow();
    const secret = process.env.E2E_TOTP_SECRET;
    test.skip(!secret, "needs the run's authenticator secret");
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("WebAuthn.enable");
    const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
      options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
    });
    const name = `E2E unlock ${Date.now().toString(36)}`;
    const item = page.getByRole("listitem").filter({ hasText: name });
    await page.goto("/admin/account");
    await page.getByLabel("Name (optional)", { exact: true }).fill(name);
    await page.getByRole("button", { name: "Add a passkey", exact: true }).click();
    await expect(item).toBeVisible({ timeout: 15_000 });
    try {
      await page.goto("/admin/ai");
      const unlock = page.getByRole("button", { name: "Unlock with a check" });
      const passkey = page.getByRole("button", { name: "Use a passkey" });
      const timer = page.getByRole("timer");

      await cdp.send("WebAuthn.setUserVerified", { authenticatorId, isUserVerified: false });
      await unlock.click();
      await passkey.click();
      await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible({ timeout: 15_000 });
      await expect(timer).toHaveCount(0);

      // The started passkey ended any earlier code ticket: the code form must fetch a new one.
      await expect(passkey).toBeEnabled();
      await page.getByLabel("Authenticator code").fill(totpAt(secret!, Date.now() + 30_000));
      await expect(timer).toBeVisible();
      await page.getByRole("button", { name: "Lock now" }).click();

      await cdp.send("WebAuthn.setUserVerified", { authenticatorId, isUserVerified: true });
      await unlock.click();
      await passkey.click();
      await expect(timer).toBeVisible({ timeout: 15_000 });
      // The window is stored on the server, not only shown.
      await page.reload();
      await expect(timer).toBeVisible();
      await page.getByRole("button", { name: "Lock now" }).click();
      await expect(unlock).toBeVisible();
    } finally {
      await page.goto("/admin/account");
      await item.locator("summary").click();
      await item.getByLabel("Your password", { exact: true }).fill(process.env.E2E_PASSWORD ?? "");
      await item.getByRole("button", { name: "Remove", exact: true }).click();
      await expect(item).toHaveCount(0);
    }
  });
});

test.describe("manager", () => {
  test.use({ storageState: STORAGE_STATE.manager });

  test("sees only Chatbot in the AI group; the overview and Blog writer are not found", async ({ page }) => {
    await expectAdminNotFound(page, "/admin/ai");
    await page.goto("/admin/chatbot");
    await expect(page.locator('a[href="/admin/chatbot"]').first()).toBeVisible();
    await expect(page.locator('a[href="/admin/ai"]')).toHaveCount(0);
    await expect(page.locator('a[href="/admin/ai/blog"]')).toHaveCount(0);
    await expectAdminNotFound(page, "/admin/ai/activity");
    await expectAdminNotFound(page, "/admin/ai/providers");
    await expectAdminNotFound(page, "/admin/ai/blog");
  });
});

test.describe("editor", () => {
  test.use({ storageState: STORAGE_STATE.editor });

  test("sees nothing new: no AI group and the overview is not found", async ({ page }) => {
    await expectAdminNotFound(page, "/admin/ai");
    await expectAdminNotFound(page, "/admin/ai/activity");
    await expectAdminNotFound(page, "/admin/ai/providers");
    await expectAdminNotFound(page, "/admin/ai/blog");
    await expectAdminNotFound(page, "/admin/chatbot/settings");
    await page.goto("/admin/blog");
    await expect(page.locator('a[href="/admin/chatbot"]')).toHaveCount(0);
    await expect(page.locator('a[href="/admin/ai"]')).toHaveCount(0);
  });
});
