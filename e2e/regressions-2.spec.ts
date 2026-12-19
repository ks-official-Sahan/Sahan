import { expect, test } from "./test";

import { STORAGE_STATE, waitForHydration } from "./helpers";

// Regression tests mined from git history (batch 2).
// Each test names the fixing commit it guards. Admin tests create uniquely named
// data and delete it. Nothing here calls an AI provider, mail, or Turnstile.

const EVENTUAL = { timeout: 15_000 };
const uniqueId = (workerIndex: number) => `e2e-2-${workerIndex}-${Date.now().toString(36)}`;

test.describe("anonymous regressions", () => {
  // Regression 73ac5cb: the contact token GET was charged to contact:ip (5/hour), so a
  // few page opens locked the form. Issuing a token must never be rate limited or cached.
  test("the contact token endpoint keeps answering 200 and is not cached", async ({ request }) => {
    for (let i = 0; i < 8; i += 1) {
      const response = await request.get("/api/contact/token");
      expect(response.status(), `attempt ${i + 1}`).toBe(200);
      expect(response.headers()["cache-control"]).toContain("no-store");
    }
  });

  // Regression 078130c: fonts were fetched from fonts.googleapis.com and fell back silently
  // when that failed. Poppins and Righteous are now self-hosted via next/font/local.
  test("public pages load their fonts from this origin, not Google Fonts", async ({ page }) => {
    const external: string[] = [];
    const selfHosted: string[] = [];
    page.on("request", (request) => {
      const url = request.url();
      if (/fonts\.(googleapis|gstatic)\.com/.test(url)) external.push(url);
      if (url.includes("/_next/static/media/") && url.endsWith(".woff2")) selfHosted.push(url);
    });
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    expect(external).toEqual([]);
    expect(selfHosted.length).toBeGreaterThan(0);
  });

  // Regression ebc34b5: an unknown post slug streamed a 200 soft 404 from the (list) route group.
  test("an unknown /updates slug answers a real 404 with the site not-found page", async ({ page }) => {
    const response = await page.goto(`/updates/e2e-missing-${Date.now().toString(36)}`);
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "404" })).toBeVisible();
  });
});

test.describe("owner regressions", () => {
  test.use({ storageState: STORAGE_STATE.owner });

  // Regression e74cb04: after a create redirect the "new" draft stayed in localStorage and was
  // restored into the next new-post screen, so a finished post looked like it was still open.
  test("a created post leaves no new-post draft behind", async ({ page }) => {
    test.setTimeout(180_000);
    const id = uniqueId(test.info().workerIndex);
    const title = `E2E blog draft ${id}`;
    const draftKey = "sahan-admin:blog-draft:new";

    await page.goto("/admin/blog/new");
    await waitForHydration(page);
    await page.getByLabel("Post title").fill(title);
    await page.getByLabel("Slug", { exact: true }).fill(id);
    await page.getByLabel("Category", { exact: true }).fill("E2E");
    await page
      .getByLabel("Post body")
      .fill(Array.from({ length: 60 }, () => "Notes from the e2e blog draft check.").join(" "));
    await expect
      .poll(() => page.evaluate((key) => localStorage.getItem(key) !== null, draftKey), EVENTUAL)
      .toBe(true);

    await page.getByRole("button", { name: "Save draft", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/blog\/(?!new$)[^/]+$/, { timeout: 30_000 });
    await expect
      .poll(() => page.evaluate((key) => localStorage.getItem(key), draftKey), EVENTUAL)
      .toBeNull();

    await page.goto("/admin/blog/new");
    await waitForHydration(page);
    await expect(page.getByLabel("Post title")).toHaveValue("");

    // Cleanup: delete the draft from the list bulk bar (window.confirm is accepted).
    await page.goto(`/admin/blog?q=${encodeURIComponent(title)}`);
    await expect(page.getByLabel("Search posts by title")).toHaveValue(title);
    await page.getByLabel(`Select ${title}`).check();
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.getByRole("row").filter({ hasText: title })).toHaveCount(0);
  });
});
