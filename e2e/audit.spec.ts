import { expect, test, type Page } from "./test";

import { expectAdminNotFound, STORAGE_STATE, waitForHydration } from "./helpers";

// The audit log, as the owner (SUPER_ADMIN, who holds viewAuditLogs and exportData).
// The test makes its own user, deletes it, then finds both events in the log.
// The fixture users are never changed.

const runId = () => `e2e-${test.info().workerIndex}-${Date.now().toString(36)}`;

/** Hydration resets typed input that came before it, so wait for React before filling forms. */
/** Filters the audit log by actor and action through the page's own form. Retried: the row can land a moment later. */
async function expectAuditRow(page: Page, action: string, email: string) {
  await expect(async () => {
    await page.goto("/admin/audit");
    await waitForHydration(page);
    await page.getByLabel("Actor email", { exact: true }).fill("owner@e2e.test");
    await page.getByLabel("Action", { exact: true }).fill(action);
    await page.getByRole("button", { name: "Filter", exact: true }).click();
    await expect(page.getByRole("row").filter({ hasText: email }).filter({ hasText: action })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
}

test.describe("audit log (owner)", () => {
  test.use({ storageState: STORAGE_STATE.owner });

  test("creating and deleting a user writes matching audit rows", async ({ page }) => {
    const email = `e2e-audit-${runId()}@e2e.test`;

    await page.goto("/admin/users");
    await waitForHydration(page);
    const create = page.locator("form").filter({ has: page.getByRole("button", { name: "Create user", exact: true }) });
    await create.getByLabel("Name", { exact: true }).fill(`Audit ${email}`);
    await create.locator('input[name="email"]').fill(email);
    await create.getByLabel("Role", { exact: true }).selectOption("EDITOR");
    await create.getByLabel("Show me a one-time password").check();
    await create.getByRole("button", { name: "Create user", exact: true }).click();
    await expectAuditRow(page, "user.created", email);

    // Delete it again, so the log holds only this test's own two rows for the email.
    await expect(async () => {
      await page.goto(`/admin/users?q=${encodeURIComponent(email)}`);
      await waitForHydration(page);
      await page.getByRole("row").filter({ hasText: email }).getByRole("button", { name: /^Manage/ }).click();
      await expect(page.getByRole("dialog")).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 20_000 });
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel(`Type ${email} to confirm`, { exact: true }).fill(email);
    page.once("dialog", (confirm) => confirm.accept());
    await dialog.getByRole("button", { name: "Delete user", exact: true }).click();
    await expectAuditRow(page, "user.deleted", email);
  });

  test("the export returns the audit log as CSV", async ({ page }) => {
    const response = await page.request.get("/api/admin/export/audit");
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("text/csv");
    const body = await response.text();
    expect(body.split("\r\n")[0]).toBe("time (UTC),actor,action,entity type,entity id,ip,user agent,before,after,meta");
  });
});

test.describe("audit export without a session", () => {
  test("answers 404 to a request with no session", async ({ browser }) => {
    const context = await browser.newContext();
    try {
      const response = await context.request.get("/api/admin/export/audit");
      expect(response.status()).toBe(404);
    } finally {
      await context.close();
    }
  });
});

test.describe("audit log (editor)", () => {
  test.use({ storageState: STORAGE_STATE.editor });

  test("an editor cannot open the audit log or its export", async ({ page }) => {
    // EDITOR does not hold viewAuditLogs (lib/auth/kit-config.ts), so both answer 404.
    await expectAdminNotFound(page, "/admin/audit");
    const response = await page.request.get("/api/admin/export/audit");
    expect(response.status()).toBe(404);
  });
});
