/**
 * Regression tests mined from git history (batch 3).
 */
import { expect, test } from "./test";

import { STORAGE_STATE } from "./helpers";

// Regression f7a47f5: /api/auth/expire answered a blank 404 to strangers and cross-site links; it must redirect to the styled not-found page.
test("GET /api/auth/expire with no session redirects to the styled /not-found page", async ({ request }) => {
  const res = await request.get("/api/auth/expire", { maxRedirects: 0 });
  expect(res.status()).toBe(303);
  expect(res.headers()["location"]).toContain("/not-found");
  expect(res.headers()["cache-control"]).toBe("no-store");
});

// Regression f7a47f5: a cross-site GET must not expire the session and must not answer a blank 404.
test("GET /api/auth/expire from a cross-site origin redirects to /not-found", async ({ request }) => {
  const res = await request.get("/api/auth/expire", {
    maxRedirects: 0,
    headers: { "sec-fetch-site": "cross-site" },
  });
  expect(res.status()).toBe(303);
  expect(res.headers()["location"]).toContain("/not-found");
  expect(res.headers()["set-cookie"] ?? "").not.toMatch(/session/i);
});

test.describe("admin pages with Mantine-backed pickers", () => {
  test.use({ storageState: STORAGE_STATE.owner });

  // Regression 0eccfe0: /admin had no MantineProvider, so MediaPicker threw "MantineProvider was not found" and crashed the page.
  test("the media library renders without a Mantine provider error", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    await page.goto("/admin/media/library");
    await page.waitForLoadState("networkidle");
    await expect(page.getByText(/Something went wrong|Application error/)).toHaveCount(0);
    expect(errors.filter((message) => /MantineProvider/.test(message))).toEqual([]);
  });
});

// Regression 8de5b1e: the footer and theme controls lacked accessible names and roles, failing WCAG (axe-core clean pass).
test("public site exposes named footer navigations and a named theme radiogroup", async ({ page }) => {
  await page.goto("/");
  for (const name of ["Site", "Elsewhere", "Legal"]) {
    await expect(page.locator("footer").getByRole("navigation", { name, exact: true })).toBeAttached();
  }
  await expect(page.getByRole("radiogroup", { name: "Theme" }).first()).toBeAttached({ timeout: 15_000 });
});
