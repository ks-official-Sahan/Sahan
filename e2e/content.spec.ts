import { expect, test, type Locator, type Page, hydrating } from "./test";
import type { APIRequestContext } from "@playwright/test";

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
  for (const label of ["Home", "About", "Works", "Updates", "Contact", "Feedback", "CV", "Privacy request", "Site-wide"]) {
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

/** Opens one section of a Content page editor, whichever state it was left in. */
async function openSection(page: Page, slug: string, label: string): Promise<Locator> {
  await page.goto(`/admin/content/${slug}`);
  const section = page.locator("details").filter({ has: page.getByText(label, { exact: true }) });
  if (!(await section.evaluate((el) => (el as HTMLDetailsElement).open))) await section.locator("summary").first().click();
  return section;
}

/** The HTML of a public page. An error page must not pass for one that lacks something. */
async function htmlOf(request: APIRequestContext, path: string): Promise<string> {
  const response = await request.get(path);
  expect(response.status(), path).toBe(200);
  return response.text();
}

async function publishSection(page: Page, section: Locator) {
  await section.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.getByText("Draft saved. Visitors do not see it until it is published.")).toBeVisible();
  await section.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText("Published. The public pages update within moments.")).toBeVisible();
}

test("a section switched off leaves the public page, and comes back", async ({ page, request }) => {
  test.setTimeout(120_000);
  const card = 'href="/feedback#share"';
  const set = async (shown: boolean) => {
    const section = await openSection(page, "contact", "Show or hide sections");
    const box = section.getByLabel("Feedback card", { exact: true });
    if ((await box.isChecked()) === shown) return;
    await box.setChecked(shown);
    await publishSection(page, section);
  };
  try {
    await set(false);
    await expect(async () => expect(await htmlOf(request, "/contact")).not.toContain(card)).toPass(EVENTUAL);
  } finally {
    await set(true);
  }
  await expect(async () => expect(await htmlOf(request, "/contact")).toContain(card)).toPass(EVENTUAL);
});

test("the main button in Site-wide menus changes on every page", async ({ page, request }) => {
  test.setTimeout(120_000);
  const marker = `E2E ${Date.now().toString(36)}`;
  const open = async () => {
    const section = await openSection(page, "site", "Menus");
    return { section, label: section.getByRole("group", { name: "Main button" }).getByRole("textbox").first() };
  };
  const set = async (value: string) => {
    const { section, label } = await open();
    if ((await label.inputValue()) === value) return;
    await label.fill(value);
    await publishSection(page, section);
  };
  const original = await (await open()).label.inputValue();
  try {
    await set(marker);
    for (const path of ["/", "/cv", "/privacy"]) {
      await expect(async () => expect(await htmlOf(request, path)).toContain(marker)).toPass(EVENTUAL);
    }
  } finally {
    await set(original);
  }
  await expect(async () => expect(await htmlOf(request, "/cv")).not.toContain(marker)).toPass(EVENTUAL);
});

test("each page with its own view has a preview", async ({ page }) => {
  for (const [slug, heading] of [["feedback", "Client feedback"], ["cv", "Sahan"], ["privacy-request", "Ask about your data"]]) {
    await page.goto(`/preview/${slug}`);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
  }
});
