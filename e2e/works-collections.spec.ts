import { expect, test, type Locator, type Page } from "./test";

import { STORAGE_STATE } from "./helpers";

// Works collections beyond the project publish journey (e2e/works.spec.ts):
// experience entries, service and skill groups, project edit/feature/trash,
// and the editor role's limits. Every row and name is unique per worker and run.

test.use({ storageState: STORAGE_STATE.owner });

// Next.js native window.confirm used by ConfirmSubmitButton. Must be armed before the click.
function acceptNextDialog(page: Page) {
  page.once("dialog", (dialog) => void dialog.accept());
}

// Navigates and waits until React has hydrated the page and every form is
// wired. A click on a form that is not yet wired posts nothing: the browser
// submits the placeholder action and refuses it.
async function gotoReady(page: Page, url: string) {
  await page.goto(url);
  await page.waitForFunction(() => {
    const hydrated = (el: Element) => Object.keys(el).some((key) => key.startsWith("__reactProps"));
    const heading = document.querySelector("h1");
    return heading !== null && hydrated(heading) && [...document.querySelectorAll("form")].every(hydrated);
  });
}

// Opens a row's edit page by URL. Clicking the link raced client navigation.
async function openEdit(page: Page, row: Locator) {
  const href = await row.getByRole("link", { name: "Edit", exact: true }).getAttribute("href");
  await gotoReady(page, href ?? "");
}

// Fills a form field and retries until the value sticks. Inputs filled before
// hydration can be reset, which left required fields empty on submit.
async function fillField(page: Page, label: string, value: string) {
  const field = page.getByLabel(label, { exact: true });
  await expect(async () => {
    await field.fill(value);
    await expect(field).toHaveValue(value, { timeout: 500 });
  }).toPass({ timeout: 10_000 });
}

function uniqueId() {
  return `e2e-${test.info().workerIndex}-${Date.now().toString(36)}`;
}

// Create and update actions redirect on success, and server actions can take
// longer than the default 5s under parallel load.
const REDIRECT_TIMEOUT = { timeout: 15_000 };

async function createExperience(page: Page, company: string, role: string) {
  await gotoReady(page, "/admin/works/experience/new");
  await fillField(page, "Company", company);
  await fillField(page, "Role", role);
  await fillField(page, "Period", "2025 — Present");
  await page.getByRole("button", { name: "Create experience entry" }).click();
  await expect(page).toHaveURL(/\/admin\/works\/experience$/, REDIRECT_TIMEOUT);
}

test("an experience entry goes draft, public, then draft again", async ({ page }) => {
  const id = uniqueId();
  const company = `E2E Co ${id}`;

  await createExperience(page, company, `E2E Role ${id}`);

  const row = page.getByRole("row").filter({ hasText: company });
  await expect(row.getByRole("button", { name: "Publish", exact: true })).toBeVisible();

  // Publish from the list; the status button toggles.
  await row.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(row.getByRole("button", { name: "Unpublish", exact: true })).toBeVisible();

  // Published experience renders on /about.
  await expect(async () => {
    await gotoReady(page, "/about");
    await expect(page.getByText(company).first()).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });

  // Unpublish from the list; it leaves /about.
  await gotoReady(page, "/admin/works/experience");
  await row.getByRole("button", { name: "Unpublish", exact: true }).click();
  await expect(row.getByRole("button", { name: "Publish", exact: true })).toBeVisible();
  await expect(async () => {
    await gotoReady(page, "/about");
    await expect(page.getByText(company)).toHaveCount(0, { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
});

test("an experience entry deleted from its edit page moves to the trash", async ({ page }) => {
  const id = uniqueId();
  const company = `E2E Co ${id}`;
  const role = `E2E Role ${id}`;

  await createExperience(page, company, role);

  const row = page.getByRole("row").filter({ hasText: company });
  await openEdit(page, row);
  acceptNextDialog(page);
  await page.getByRole("button", { name: "Delete entry" }).click();
  await expect(page).toHaveURL(/\/admin\/works\/experience$/, REDIRECT_TIMEOUT);
  await expect(page.getByRole("row").filter({ hasText: company })).toHaveCount(0);

  await gotoReady(page, "/admin/trash");
  await expect(page.getByRole("row").filter({ hasText: `${role} at ${company}` })).toBeVisible();
});

test("a service group is created, opened and deleted", async ({ page }) => {
  const name = `E2E Services ${uniqueId()}`;

  await gotoReady(page, "/admin/works/services/create");
  await fillField(page, "Name", name);
  await page.getByRole("button", { name: "Create group", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/works\/services$/, REDIRECT_TIMEOUT);

  const row = page.getByRole("row").filter({ hasText: name });
  await expect(row).toBeVisible();
  await openEdit(page, row);
  await expect(page).toHaveURL(/\/admin\/works\/services\/[^/]+$/);

  acceptNextDialog(page);
  await page.getByRole("button", { name: "Delete group", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/works\/services$/, REDIRECT_TIMEOUT);
  await expect(page.getByRole("row").filter({ hasText: name })).toHaveCount(0);
});

test("a skill group is created, opened and deleted", async ({ page }) => {
  const key = uniqueId();
  const label = `E2E Skills ${key}`;

  await gotoReady(page, "/admin/works/skills/create");
  await fillField(page, "Key", key);
  await fillField(page, "Label", label);
  await page.getByRole("button", { name: "Create group", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/works\/skills$/, REDIRECT_TIMEOUT);

  const row = page.getByRole("row").filter({ hasText: label });
  await expect(row).toBeVisible();
  await openEdit(page, row);
  await expect(page).toHaveURL(/\/admin\/works\/skills\/[^/]+$/);

  acceptNextDialog(page);
  await page.getByRole("button", { name: "Delete group", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/works\/skills$/, REDIRECT_TIMEOUT);
  await expect(page.getByRole("row").filter({ hasText: label })).toHaveCount(0);
});

async function createProject(page: Page, title: string, slug: string) {
  await gotoReady(page, "/admin/works/projects/new");
  await fillField(page, "Title", title);
  await fillField(page, "Slug", slug);
  await fillField(page, "Tagline", "First tagline");
  await fillField(page, "Description", "Created by e2e/works-collections.spec.ts.");
  await fillField(page, "Role", "Engineer");
  await fillField(page, "Year", "2026");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page).toHaveURL(/\/admin\/works\/projects$/, REDIRECT_TIMEOUT);
}

test("a project is created, edited, featured and unfeatured", async ({ page }) => {
  const slug = uniqueId();
  const title = `E2E Project ${slug}`;
  const tagline = `Edited tagline ${slug}`;

  await createProject(page, title, slug);

  const row = page.getByRole("row").filter({ hasText: title });
  await expect(row).toBeVisible();

  // Edit the tagline; saving redirects back to the list.
  await openEdit(page, row);
  await fillField(page, "Tagline", tagline);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL(/\/admin\/works\/projects$/, REDIRECT_TIMEOUT);
  await openEdit(page, row);
  await expect(page.getByLabel("Tagline", { exact: true })).toHaveValue(tagline);

  // Feature from the list, then unfeature. The button text is the state.
  await gotoReady(page, "/admin/works/projects");
  await row.getByRole("button", { name: "Feature", exact: true }).click();
  await expect(row.getByRole("button", { name: "Unfeature", exact: true })).toBeVisible();
  // Wait for the unfeature action to finish before reloading; a reload mid-action cancels it.
  const unfeatured = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/admin/works/projects"));
  await row.getByRole("button", { name: "Unfeature", exact: true }).click();
  await unfeatured;
  await page.reload();
  await expect(page.getByRole("row").filter({ hasText: title }).getByRole("button", { name: "Feature", exact: true })).toBeVisible();
});

// Regression: the edit page's delete form once sat nested in the edit form.
test("a project deleted from its edit page moves to the trash", async ({ page }) => {
  const slug = uniqueId();
  const title = `E2E Project ${slug}`;

  await createProject(page, title, slug);

  await openEdit(page, page.getByRole("row").filter({ hasText: title }));
  acceptNextDialog(page);
  await page.getByRole("button", { name: "Delete project" }).click();
  await expect(page).toHaveURL(/\/admin\/works\/projects$/, REDIRECT_TIMEOUT);
  await expect(page.getByRole("row").filter({ hasText: title })).toHaveCount(0);

  await gotoReady(page, "/admin/trash");
  await expect(page.getByRole("row").filter({ hasText: title })).toBeVisible();
});

// EDITOR holds editCollections but not publishCollections (lib/auth/kit-config.ts).
// Create and edit work; publish, feature and delete controls are not offered.
test.describe("editor role", () => {
  test.use({ storageState: STORAGE_STATE.editor });

  test("an editor creates an experience entry and sees no publish or delete controls", async ({ page }) => {
    const company = `E2E Editor Co ${uniqueId()}`;

    await gotoReady(page, "/admin/works/experience/new");
    await fillField(page, "Company", company);
    await fillField(page, "Role", "Editor role");
    await fillField(page, "Period", "2026");
    await page.getByRole("button", { name: "Create experience entry" }).click();
    await expect(page).toHaveURL(/\/admin\/works\/experience$/, REDIRECT_TIMEOUT);

    const row = page.getByRole("row").filter({ hasText: company });
    await expect(row).toBeVisible();
    await expect(row.getByText("Draft", { exact: true })).toBeVisible();
    await expect(row.getByRole("button", { name: "Draft", exact: true })).toHaveCount(0);

    await openEdit(page, row);
    await expect(page.getByRole("button", { name: "Save changes" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Publish", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Delete entry" })).toHaveCount(0);
  });

  test("an editor creates a project and sees no feature or publish controls", async ({ page }) => {
    const slug = uniqueId();
    const title = `E2E Editor Project ${slug}`;

    await gotoReady(page, "/admin/works/projects/new");
    await fillField(page, "Title", title);
    await fillField(page, "Slug", slug);
    await fillField(page, "Tagline", "Made by the editor role");
    await fillField(page, "Description", "Created by e2e/works-collections.spec.ts.");
    await fillField(page, "Role", "Engineer");
    await fillField(page, "Year", "2026");
    await page.getByRole("button", { name: "Create project" }).click();
    await expect(page).toHaveURL(/\/admin\/works\/projects$/, REDIRECT_TIMEOUT);

    const row = page.getByRole("row").filter({ hasText: title });
    await expect(row).toBeVisible();
    await expect(row.getByRole("button", { name: "Feature", exact: true })).toHaveCount(0);
    await expect(row.getByText("Draft", { exact: true })).toBeVisible();

    await openEdit(page, row);
    await expect(page.getByRole("button", { name: "Save changes" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Publish", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Delete project" })).toHaveCount(0);
  });
});
