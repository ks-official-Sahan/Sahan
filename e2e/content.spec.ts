import { expect, test, type Locator, type Page, hydrating } from "./test";

import { STORAGE_STATE } from "./helpers";

// CMS pages: owner edits the Updates hero subtitle, publishes it, checks the
// public page, then restores the original text. Preview is checked signed in
// and signed out (a fresh context with no session).

test.use({ storageState: STORAGE_STATE.owner });

const EVENTUAL = { timeout: 30_000, intervals: [1_000, 2_000, 5_000] };

/** The Hero section's <details> on the Updates editor page. */
function heroSection(page: Page): Locator {
  return page.locator("details").filter({ has: page.getByText("Hero section", { exact: true }) });
}

/** Opens the Hero section if it is closed (a leftover draft opens it already). */
async function openHero(page: Page): Promise<Locator> {
  await page.goto("/admin/content/updates");
  const hero = heroSection(page);
  const subtitle = hero.getByLabel("Subtitle", { exact: true });
  // A leftover draft renders the section open; clicking its summary would close it.
  if (!(await hero.evaluate((el) => (el as HTMLDetailsElement).open))) await hero.locator("summary").click();
  await expect(subtitle).toBeVisible();
  return hero;
}

test("content list shows the editable pages", async ({ page }) => {
  await page.goto("/admin/content");
  await expect(page.getByRole("heading", { name: "Content", exact: true })).toBeVisible();
  for (const label of ["Home", "About", "Works", "Updates", "Contact"]) {
    await expect(page.getByText(label, { exact: true }).first()).toBeVisible();
  }
  await expect(page.locator('a[href="/admin/content/updates"]').first()).toBeVisible();
});

test("editing the Updates hero subtitle publishes it and restores the original", async ({ page, request }) => {
  test.setTimeout(120_000);
  const marker = `E2E content ${test.info().workerIndex}-${Date.now().toString(36)}`;

  const hero = await openHero(page);
  const subtitle = hero.getByLabel("Subtitle", { exact: true });
  const original = await subtitle.inputValue();

  /** Saves the value as a draft, then publishes it, both scoped to the Hero section. */
  async function saveAndPublish(value: string) {
    await subtitle.fill(value);
    await hero.getByRole("button", { name: "Save draft", exact: true }).click();
    await expect(page.getByText("Draft saved. Visitors do not see it until it is published.")).toBeVisible();
    await hero.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(page.getByText("Published. The public pages update within moments.")).toBeVisible();
  }

  try {
    await saveAndPublish(marker);

    await expect(async () => {
      const response = await request.get("/updates");
      expect(response.status()).toBe(200);
      expect(await response.text()).toContain(marker);
    }).toPass(EVENTUAL);
  } finally {
    // Restore even when an assertion above failed. Skip the save when the value is already back.
    const again = await openHero(page);
    if ((await again.getByLabel("Subtitle", { exact: true }).inputValue()) !== original) {
      await again.getByLabel("Subtitle", { exact: true }).fill(original);
      await again.getByRole("button", { name: "Save draft", exact: true }).click();
      await expect(page.getByText("Draft saved. Visitors do not see it until it is published.")).toBeVisible();
      await again.getByRole("button", { name: "Publish", exact: true }).click();
      await expect(page.getByText("Published. The public pages update within moments.")).toBeVisible();
    }
  }

  await expect(async () => {
    const response = await request.get("/updates");
    expect(await response.text()).not.toContain(marker);
  }).toPass(EVENTUAL);
});

test("preview renders for a signed-in editor and not for a visitor", async ({ page, browser }) => {
  // Signed in: preview/[page] passes requirePermission("editPages") and renders the Updates view.
  const signedIn = await page.goto("/preview/updates");
  expect(signedIn?.status()).toBe(200);
  await expect(page.locator("#updates-title")).toBeVisible();
  await expect(page.getByText("Preview with your saved drafts.")).toBeVisible();

  // Signed out: a fresh context with no session. requirePermission calls notFound(),
  // so the page body never carries the Updates view or the preview banner. The
  // status may stay 200 when the response streams, so assert the body, not the code.
  const visitor = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  try {
    const visitorPage = hydrating(await visitor.newPage());
    await visitorPage.goto("/preview/updates");
    const body = await visitorPage.content();
    expect(body).not.toContain('id="updates-title"');
    expect(body).not.toContain("Preview with your saved drafts.");
  } finally {
    await visitor.close();
  }
});
