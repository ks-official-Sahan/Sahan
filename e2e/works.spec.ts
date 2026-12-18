import { expect, test } from "./test";

import { STORAGE_STATE, waitForHydration } from "./helpers";

// Works collections: create a project as a draft, publish it to the public
// site, then unpublish it. Each run uses its own slug,
// so parallel workers and reruns against one database never collide.
test.use({ storageState: STORAGE_STATE.owner });

test("a project goes from draft to the public site and back", async ({ page }) => {
  const slug = `e2e-project-${Date.now().toString(36)}`;
  const title = `E2E Project ${slug}`;

  await page.goto("/admin/works/projects/new");
  await waitForHydration(page);
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Slug").fill(slug);
  await page.getByLabel("Tagline").fill("A project made by the e2e suite");
  await page.getByLabel("Description").fill("Created, published, unpublished and deleted by e2e/works.spec.ts.");
  await page.getByLabel("Role").fill("Engineer");
  await page.getByLabel("Year").fill("2026");
  await page.getByRole("button", { name: "Create project" }).click();
  // A created project lands in the list as a draft.
  await expect(page).toHaveURL(/\/admin\/works\/projects$/);
  const row = page.getByRole("row").filter({ hasText: title });
  await expect(row.getByRole("button", { name: "Publish", exact: true })).toBeVisible();

  // Drafts are never public.
  const hidden = await page.request.get(`/works/${slug}`);
  expect(hidden.status()).toBe(404);

  // Publish from the list: the status button toggles it.
  await row.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(row.getByRole("button", { name: "Unpublish", exact: true })).toBeVisible();

  // invalidate() reached the public page and the list.
  await expect(async () => {
    const shown = await page.request.get(`/works/${slug}`);
    expect(shown.status()).toBe(200);
  }).toPass({ timeout: 15_000 });
  await page.goto(`/works/${slug}`);
  await expect(page.getByRole("heading", { name: title })).toBeVisible();

  // Unpublish: the public page goes away again.
  await page.goto("/admin/works/projects");
  await row.getByRole("button", { name: "Unpublish", exact: true }).click();
  await expect(row.getByRole("button", { name: "Publish", exact: true })).toBeVisible();
  await expect(async () => {
    const gone = await page.request.get(`/works/${slug}`);
    expect(gone.status()).toBe(404);
  }).toPass({ timeout: 15_000 });
});

test("an invalid project is refused with field errors and nothing is created", async ({ page }) => {
  await page.goto("/admin/works/projects/new");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByText("Some fields need attention.").first()).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/works\/projects\/new$/);
});

test("a project with a slug that is already taken is refused and nothing is created", async ({ page }) => {
  // Any public project's slug is taken.
  await page.goto("/works");
  const taken = (await page.locator('main a[href^="/works/"]').first().getAttribute("href"))!.split("/").pop()!;

  await page.goto("/admin/works/projects/new");
  await waitForHydration(page);
  await page.getByLabel("Title").fill(`Duplicate ${taken}`);
  await page.getByLabel("Slug").fill(taken);
  await page.getByLabel("Tagline").fill("Should never be saved");
  await page.getByLabel("Description").fill("e2e/works.spec.ts duplicate-slug check.");
  await page.getByLabel("Role").fill("Engineer");
  await page.getByLabel("Year").fill("2026");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByText("A project with this slug already exists.").first()).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/works\/projects\/new$/);
});
