/**
 * Is the site up? The few checks that must pass before anything else matters. Read-only and
 * without a sign-in or a fixture, so the same file runs against a local build and against
 * production after each deployment (.github/workflows/smoke.yml):
 *   E2E_SUITE=smoke E2E_BASE_URL=https://example.com pnpm exec playwright test
 */
import { expect, test } from "./test";

import type { Page } from "@playwright/test";

// Two messages only WebKit logs, and neither is a fault of the page: a link prefetch cancelled by the next
// navigation ("due to access control checks"), and the https Turnstile frame reaching the plain-http test origin.
const WEBKIT_NOISE = /due to access control checks|Blocked a frame with origin "https:\/\/challenges\.cloudflare\.com"/;

/** Opens a page and checks what every page owes: 200, a heading, a title, no script error, no missing build file. */
async function opens(page: Page, path: string) {
  const errors: string[] = [];
  page.on("pageerror", (error) => {
    if (!WEBKIT_NOISE.test(error.message)) errors.push(error.message);
  });
  // A build file that is not there means the deployment and its pages do not match.
  page.on("response", (response) => {
    if (response.status() >= 400 && new URL(response.url()).pathname.startsWith("/_next/static/")) errors.push(`${response.status()} ${response.url()}`);
  });
  const response = await page.goto(path); // resolves once hydrated (e2e/test.ts)
  expect(response?.status(), path).toBe(200);
  await expect(page.locator("h1").first()).toBeVisible();
  expect(await page.title(), path).not.toBe("");
  expect(errors, path).toEqual([]);
}

const PAGES = ["/", "/about", "/works", "/updates", "/contact", "/feedback", "/cv", "/privacy", "/privacy/request", "/cookies", "/terms", "/refunds"];

for (const path of PAGES) {
  test(`${path} opens, hydrates and logs no page error`, async ({ page }) => {
    await opens(page, path);
  });
}

// The list may be empty on a new site: then there is no page to open, and the list page itself is checked above.
for (const list of ["/works", "/updates"]) {
  test(`the first page linked from ${list} opens`, async ({ page }) => {
    await page.goto(list);
    const href = await page.locator(`main a[href^="${list}/"]`).first().getAttribute("href", { timeout: 2_000 }).catch(() => null);
    test.skip(!href, `nothing is published under ${list}`);
    await opens(page, href!);
  });
}

test("a link in the header changes the page without a reload", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => ((window as unknown as { smokeMark: boolean }).smokeMark = true));
  // A phone has the links in a drawer (the "browsers" suite runs this spec as two phones).
  const menu = page.getByRole("button", { name: "Open navigation" });
  if (await menu.isVisible()) {
    await menu.click();
    await page.locator('#mobile-nav-drawer a[href="/works"]').first().click();
  } else {
    await page.locator('header a[href="/works"]').first().click();
  }
  await expect(page).toHaveURL(/\/works$/);
  await expect(page.locator("h1").first()).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { smokeMark?: boolean }).smokeMark)).toBe(true);
});

test("the server answers its own health check", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({ ok: true });
});

test("crawlers get a sitemap and rules", async ({ request }) => {
  const sitemap = await request.get("/sitemap.xml");
  expect(sitemap.status()).toBe(200);
  // An index: its files name the site's main address, so only their paths are asked of this server.
  const files = [...(await sitemap.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => new URL(match[1]).pathname);
  expect(files.length).toBeGreaterThan(0);
  for (const file of files) expect(await (await request.get(file)).text(), file).toMatch(/<urlset[\s\S]*<loc>/);
  const robots = await request.get("/robots.txt");
  expect(robots.status()).toBe(200);
  expect(await robots.text()).toContain("Sitemap:");
});

test("the files for readers, apps and agents are served", async ({ request }) => {
  const files: [string, RegExp, RegExp][] = [
    ["/rss.xml", /xml/, /<rss[\s\S]*<channel>/],
    ["/llms.txt", /text\/(plain|markdown)/, /^# /],
    ["/md", /text\/markdown/, /^# /],
    ["/humans.txt", /text\/plain/, /\S/],
    ["/security.txt", /text\/plain/, /Contact:/],
    ["/.well-known/security.txt", /text\/plain/, /Contact:/],
    ["/.well-known/api-catalog", /json/, /linkset/],
    ["/manifest.webmanifest", /json/, /"name"/],
  ];
  for (const [path, type, body] of files) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    expect(response.headers()["content-type"], path).toMatch(type);
    expect(await response.text(), path).toMatch(body);
  }
  const image = await request.get("/opengraph-image");
  expect(image.status()).toBe(200);
  expect(image.headers()["content-type"]).toMatch(/^image\//);
});

test("the content API answers with JSON", async ({ request }) => {
  for (const name of ["projects", "posts", "services", "skills", "experience"]) {
    const response = await request.get(`/api/content/v1/${name}`);
    expect(response.status(), name).toBe(200);
    expect(response.headers()["content-type"], name).toContain("application/json");
    expect(typeof (await response.json()), name).toBe("object");
  }
});

// Without this token no contact, feedback or privacy form can be sent. Asking for one writes nothing.
test("the forms can get their token", async ({ request }) => {
  const response = await request.get("/api/contact/token");
  expect(response.status()).toBe(200);
  expect((await response.json()).token).toMatch(/^[\w-]+\.[\w-]+$/);
  expect(response.headers()["cache-control"]).toContain("no-store");
});

test("pages carry the security headers", async ({ request }) => {
  const headers = (await request.get("/")).headers();
  expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(headers["strict-transport-security"]).toContain("max-age=");
  expect(headers["x-content-type-options"]).toBe("nosniff");
});

test("the admin stays hidden from visitors, and an unknown page is a 404", async ({ request }) => {
  for (const path of ["/admin", "/admin/x.png", "/api/admin/export/leads", "/api/admin/media", "/preview/about", "/no-such-page"]) {
    expect((await request.get(path, { maxRedirects: 0 })).status(), path).toBe(404);
  }
});

test("the scheduled jobs refuse a caller without the secret", async ({ request }) => {
  for (const path of ["/api/cron/monitors", "/api/cron/backup"]) {
    expect((await request.get(path)).status(), path).toBe(401);
  }
});
