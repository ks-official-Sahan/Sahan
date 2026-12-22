// AI section of the admin menu, per role, the AI overview (#132) and the Activity log (#133). #146 and #147 extend this file.
import { expect, test } from "./test";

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

  test("Activity is in the AI group and its filters take only known values", async ({ page }) => {
    await page.goto("/admin/ai/activity");
    await expect(page.getByRole("heading", { name: "AI activity", exact: true })).toBeVisible();
    await expect(page.locator('a[href="/admin/ai/activity"]').first()).toHaveAttribute("aria-current", "page");
    await expect(page.locator('a[href="/admin/ai"]').first()).not.toHaveAttribute("aria-current", "page");

    // An unknown purpose and a malformed provider are dropped, not sent to the database: the page still renders.
    await page.goto("/admin/ai/activity?purpose=admin&provider=x%20y&before=bad");
    await expect(page.getByRole("heading", { name: "AI activity", exact: true })).toBeVisible();
    await expect(page.getByLabel("Purpose")).toHaveValue("");
    await expect(page.getByLabel("Provider")).toHaveValue("");

    await page.goto("/admin/ai/activity?purpose=chat&result=failed");
    await expect(page.getByLabel("Purpose")).toHaveValue("chat");
    await expect(page.getByLabel("Result")).toHaveValue("failed");
  });
});

test.describe("manager", () => {
  test.use({ storageState: STORAGE_STATE.manager });

  test("sees only Chatbot in the AI group; the overview is not found", async ({ page }) => {
    await expectAdminNotFound(page, "/admin/ai");
    await page.goto("/admin/chatbot");
    await expect(page.locator('a[href="/admin/chatbot"]').first()).toBeVisible();
    await expect(page.locator('a[href="/admin/ai"]')).toHaveCount(0);
    await expectAdminNotFound(page, "/admin/ai/activity");
  });
});

test.describe("editor", () => {
  test.use({ storageState: STORAGE_STATE.editor });

  test("sees nothing new: no AI group and the overview is not found", async ({ page }) => {
    await expectAdminNotFound(page, "/admin/ai");
    await expectAdminNotFound(page, "/admin/ai/activity");
    await page.goto("/admin/blog");
    await expect(page.locator('a[href="/admin/chatbot"]')).toHaveCount(0);
    await expect(page.locator('a[href="/admin/ai"]')).toHaveCount(0);
  });
});
