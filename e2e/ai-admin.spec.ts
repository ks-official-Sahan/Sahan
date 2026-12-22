// AI section of the admin menu, per role, and the AI overview (#132). #146 and #147 extend this file.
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
});

test.describe("manager", () => {
  test.use({ storageState: STORAGE_STATE.manager });

  test("sees only Chatbot in the AI group; the overview is not found", async ({ page }) => {
    await expectAdminNotFound(page, "/admin/ai");
    await page.goto("/admin/chatbot");
    await expect(page.locator('a[href="/admin/chatbot"]').first()).toBeVisible();
    await expect(page.locator('a[href="/admin/ai"]')).toHaveCount(0);
  });
});

test.describe("editor", () => {
  test.use({ storageState: STORAGE_STATE.editor });

  test("sees nothing new: no AI group and the overview is not found", async ({ page }) => {
    await expectAdminNotFound(page, "/admin/ai");
    await page.goto("/admin/blog");
    await expect(page.locator('a[href="/admin/chatbot"]')).toHaveCount(0);
    await expect(page.locator('a[href="/admin/ai"]')).toHaveCount(0);
  });
});
