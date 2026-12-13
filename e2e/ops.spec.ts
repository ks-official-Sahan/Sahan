// Operations screens: dashboard and ops pages render, webhooks, monitoring products,
// settings (chatbot greeting, maintenance read-only), backups, and editor denials.
import { expect, test, type Page } from "./test";

import { expectAdminNotFound, STORAGE_STATE, waitForHydration } from "./helpers";

test.use({ storageState: STORAGE_STATE.owner });

function uniqueId() {
  return `e2e-${test.info().workerIndex}-${Date.now().toString(36)}`;
}

// An error boundary or crash page must never reach the owner.
async function expectNoErrorBoundary(page: Page) {
  await expect(page.getByText(/Something went wrong|Application error/)).toHaveCount(0);
}

test.describe("dashboard", () => {
  test("the dashboard renders its heading and widgets", async ({ page }) => {
    await page.goto("/admin");
    await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
    await expect(page.locator("main h2, main h3").first()).toBeVisible();
    await expectNoErrorBoundary(page);
  });
});

// Opens a native <details> by its summary text, without toggling it shut when it is already open.
async function openDetails(page: Page, summaryText: string) {
  const details = page.locator("details").filter({ has: page.getByText(summaryText, { exact: true }) }).first();
  if (!(await details.evaluate((el) => (el as HTMLDetailsElement).open))) {
    await details.locator("summary").click();
  }
  await expect(details.locator("form").first()).toBeVisible();
  return details;
}

// Pages with a real h1 use the heading role; /admin/media titles itself with a styled Text, not an h1.
const OPS_PAGES: Array<{ path: string; title: string; asHeading: boolean }> = [
  { path: "/admin/media", title: "Media Library", asHeading: false },
  { path: "/admin/trash", title: "Trash", asHeading: true },
  { path: "/admin/settings", title: "Settings", asHeading: true },
  { path: "/admin/webhooks", title: "Webhooks", asHeading: true },
  { path: "/admin/monitoring", title: "Monitoring", asHeading: true },
  { path: "/admin/backups", title: "Backups", asHeading: true },
  { path: "/admin/emails", title: "Emails", asHeading: true },
  { path: "/admin/sessions", title: "Sessions", asHeading: true },
];

for (const { path, title, asHeading } of OPS_PAGES) {
  test(`${path} renders its title and no error boundary`, async ({ page }) => {
    await page.goto(path);
    const heading = asHeading
      ? page.getByRole("heading", { level: 1, name: title, exact: true })
      : page.getByText(title, { exact: true }).first();
    await expect(heading).toBeVisible();
    await expectNoErrorBoundary(page);
  });
}

test.describe("webhooks", () => {
  test("an endpoint can be added, toggled and deleted", async ({ page }) => {
    const id = uniqueId();
    const url = `https://example.invalid/${id}`;

    await page.goto("/admin/webhooks");
    await openDetails(page, "Add an endpoint");
    await page.getByLabel("Endpoint URL").fill(url);
    await page.getByRole("button", { name: "Add endpoint" }).click();
    await expect(
      page.getByText("Endpoint added. Copy its signing secret now: it is not shown again.")
    ).toBeVisible();

    const row = page.getByRole("listitem").filter({ hasText: url });
    await expect(row).toBeVisible();

    // Toggle; "Send test" and "Retry" are never clicked (they call the external URL).
    await row.getByRole("button", { name: "Turn off" }).click();
    await expect(page.getByText(/Endpoint turned (off|on)/).first()).toBeVisible();
    await expect(row.getByRole("button", { name: "Turn on" })).toBeVisible();
    await row.getByRole("button", { name: "Turn on" }).click();
    await expect(page.getByText("Endpoint turned on.")).toBeVisible();

    // Delete uses window.confirm.
    // The row's ActionForm unmounts when the endpoint goes, so its toast is not asserted here.
    page.once("dialog", (dialog) => dialog.accept());
    await row.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.getByRole("listitem").filter({ hasText: url })).toHaveCount(0);
  });
});

test.describe("monitoring", () => {
  test("a product can be created and deleted", async ({ page }) => {
    const id = uniqueId();
    const name = `E2E product ${id}`;

    await page.goto("/admin/monitoring");
    // Scope to the create form: existing products render their own Name fields.
    const details = await openDetails(page, "New Product");
    const create = details.locator("form").first();
    await create.getByLabel("Name", { exact: true }).fill(name);
    await create.getByLabel("Slug", { exact: true }).fill(id);
    await create.getByRole("button", { name: "Create Product" }).click();
    await expect(page.getByText("Product created.")).toBeVisible();

    // Smallest container holding this product's heading and its own Delete button.
    const card = page
      .locator("div")
      .filter({ has: page.getByRole("heading", { name, exact: true }) })
      .filter({ has: page.getByRole("button", { name: "Delete Product" }) })
      .last();
    page.once("dialog", (dialog) => dialog.accept());
    await card.getByRole("button", { name: "Delete Product" }).click();
    // Regression: the card's form unmounted with the product and dropped this toast (ActionForm removesItself).
    await expect(page.getByRole("region", { name: "Notifications" }).getByText("Product deleted.")).toBeVisible();
    await expect(page.getByRole("heading", { name, exact: true })).toHaveCount(0);
  });
});

test.describe("settings", () => {
  test("the chatbot greeting saves and is restored", async ({ page }) => {
    const id = uniqueId();
    await page.goto("/admin/settings");
    const greeting = page.getByLabel("Greeting", { exact: true });
    const original = await greeting.inputValue();
    await waitForHydration(page, 'textarea[name="greeting"]');
    const form = page.locator("form").filter({ has: greeting });
    try {
      await greeting.fill(`Hello from ${id}`);
      await form.getByRole("button", { name: "Save", exact: true }).click();
      await expect(page.getByText("Chatbot configuration updated.")).toBeVisible();
    } finally {
      await page.goto("/admin/settings");
      await waitForHydration(page, 'textarea[name="greeting"]');
      await page.getByLabel("Greeting", { exact: true }).fill(original);
      await page
        .locator("form")
        .filter({ has: page.getByLabel("Greeting", { exact: true }) })
        .getByRole("button", { name: "Save", exact: true })
        .click();
      await expect(page.getByText("Chatbot configuration updated.")).toBeVisible();
    }
  });

  // Read-only: maintenance mode is never toggled, it takes the public site down for parallel tests.
  test("the maintenance section is shown without being changed", async ({ page }) => {
    await page.goto("/admin/settings");
    await expect(page.locator("#maintenance")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Maintenance mode" })).toBeVisible();
  });

  // The cache section is gated by clearSystemCache, which SUPER_ADMIN may never hold
  // (SUPER_ADMIN_EXCLUDED in lib/auth/kit-config.ts). Owner cannot see "Clear cache".
  test.fixme("clearing the cache shows Cache cleared.", async () => {
    // Needs a DEVELOPER storage state: SUPER_ADMIN has no clearSystemCache.
  });
});

test.describe("backups", () => {
  test("the back-up button is disabled when storage is not configured", async ({ page }) => {
    await page.goto("/admin/backups");
    const button = page.getByRole("button", { name: /^Back up now/ });
    await expect(button).toBeVisible();
    // Never click it: it runs a real external backup. Assert the state the source renders.
    if ((await button.textContent())?.includes("(not configured)")) {
      await expect(button).toBeDisabled();
    }
  });
});

test.describe("editor role", () => {
  test.use({ storageState: STORAGE_STATE.editor });

  // EDITOR lacks manageSettings, monitoring:read, viewSessions (lib/auth/kit-config.ts DEFAULT_GRANTS).
  test("settings is not found for an editor", async ({ page }) => {
    await expectAdminNotFound(page, "/admin/settings");
  });

  test("webhooks is not found for an editor", async ({ page }) => {
    await expectAdminNotFound(page, "/admin/webhooks");
  });

  test("backups is not found for an editor", async ({ page }) => {
    await expectAdminNotFound(page, "/admin/backups");
  });

  test("emails is not found for an editor", async ({ page }) => {
    await expectAdminNotFound(page, "/admin/emails");
  });
});
