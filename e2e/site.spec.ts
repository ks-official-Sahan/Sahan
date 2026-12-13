import { expect, test, type Page } from "./test";

// Public chrome and navigation, anonymous. Nav links live in two containers:
// the desktop sidebar block (hidden below md) and the mobile drawer, so every
// lookup filters to visible elements.

const PUBLIC_PAGES = ["/", "/about", "/works", "/contact", "/cv", "/updates"] as const;

const visibleH1 = (page: Page) => page.locator("h1").filter({ visible: true });

test.describe("public pages", () => {
  for (const path of PUBLIC_PAGES) {
    test(`${path} returns 200 with one visible h1 and a title`, async ({ page }) => {
      const response = await page.goto(path);
      expect(response?.status()).toBe(200);
      await expect(visibleH1(page)).toHaveCount(1);
      await expect(page).toHaveTitle(/.+/);
    });
  }
});

test.describe("main navigation", () => {
  // Header links as rendered at desktop width; "Let's Talk" is the header's Contact CTA.
  const links: Array<[name: string, path: string]> = [
    ["About", "about"],
    ["Works", "works"],
    ["Updates", "updates"],
    ["Let's Talk", "contact"],
  ];
  for (const [name, path] of links) {
    test(`clicking ${name} navigates to /${path} and shows its h1`, async ({ page }) => {
      await page.goto("/");
      // Scoped to the header: the off-canvas sidebar drawer is also "visible" to Playwright.
      const link = page.locator(".site-header").getByRole("link", { name, exact: true }).filter({ visible: true }).first();
      // The header slides in from CSS (style/globals.css .site-header), so wait for it to settle.
      await expect(link).toBeInViewport();
      await link.click();
      await expect(page).toHaveURL(new RegExp(`/${path}/?$`));
      await expect(visibleH1(page)).toHaveCount(1);
    });
  }
});

test("unknown url returns 404 with the site not-found page", async ({ page }) => {
  const response = await page.goto("/this-does-not-exist-e2e");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "404" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to homepage" })).toBeVisible();
});

test("first Tab focuses the skip link and it targets main content", async ({ page }) => {
  await page.goto("/");
  const skip = page.getByRole("link", { name: "Skip to content" });
  await expect(skip).toHaveCount(1);
  await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  await expect(page.locator('a[href="#main-content"]')).toHaveCount(1);
});

test.describe("mobile viewport", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("home renders and the menu button opens the navigation drawer", async ({ page }) => {
    await page.goto("/");
    await expect(visibleH1(page)).toHaveCount(1);

    const opener = page.getByRole("button", { name: "Open navigation" });
    await expect(opener).toBeVisible();
    await opener.click();
    await expect(page.locator('[aria-controls="mobile-nav-drawer"]')).toHaveAttribute("aria-expanded", "true");

    const drawer = page.locator("#mobile-nav-drawer");
    await expect(drawer.getByRole("link", { name: "About", exact: true })).toBeVisible();
    await drawer.getByRole("link", { name: "About", exact: true }).click();
    await expect(page).toHaveURL(/\/about$/);
  });
});
