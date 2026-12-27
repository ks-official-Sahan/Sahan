/**
 * Is the site up? The few checks that must pass before anything else matters. Read-only and
 * without a sign-in or a fixture, so the same file runs against a local build and against
 * production after each deployment (.github/workflows/smoke.yml):
 *   E2E_SUITE=smoke E2E_BASE_URL=https://example.com pnpm exec playwright test
 */
import { expect, test } from "./test";

for (const path of ["/", "/about", "/works", "/updates", "/contact", "/feedback", "/cv", "/privacy"]) {
  test(`${path} opens, hydrates and logs no page error`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const response = await page.goto(path); // resolves once hydrated (e2e/test.ts)
    expect(response?.status()).toBe(200);
    await expect(page.locator("h1").first()).toBeVisible();
    expect(errors).toEqual([]);
  });
}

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

test("pages carry the security headers", async ({ request }) => {
  const headers = (await request.get("/")).headers();
  expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(headers["strict-transport-security"]).toContain("max-age=");
  expect(headers["x-content-type-options"]).toBe("nosniff");
});

test("the admin stays hidden from visitors, and an unknown page is a 404", async ({ request }) => {
  for (const path of ["/api/admin/export/leads", "/api/admin/media", "/no-such-page"]) {
    expect((await request.get(path)).status(), path).toBe(404);
  }
});
