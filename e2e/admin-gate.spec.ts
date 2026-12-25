import { expect, test } from "./test";

import { adminEnv, STORAGE_STATE, unlock } from "./helpers";

test("the admin is hidden until it is unlocked", async ({ page }) => {
  const login = await page.goto("/admin/login");
  expect(login?.status()).toBe(404);
  const admin = await page.goto("/admin");
  expect(admin?.status()).toBe(404);
});

test("a wrong unlock secret leaves the admin hidden", async ({ page }) => {
  const { unlockPath } = adminEnv();
  await page.goto(unlockPath);
  await page.getByLabel("Unlock secret").fill("not-the-secret-e2e");
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toHaveCount(0);
  const login = await page.goto("/admin/login");
  expect(login?.status()).toBe(404);
});

test("the right unlock secret opens the login page", async ({ page }) => {
  await unlock(page);
});

test("a known browser sees the login page once its session has ended", async ({ browser }) => {
  const context = await browser.newContext({ storageState: STORAGE_STATE.owner });
  const page = await context.newPage();
  // The status route checks the session in the database, then marks the browser as known.
  const status = await page.request.get("/api/auth/session-status");
  expect(status.ok()).toBe(true);
  const known = (await context.cookies()).filter((cookie) => cookie.name.endsWith("_known"));
  expect(known).toHaveLength(1);
  expect(known[0].httpOnly).toBe(true);

  // The session and unlock cookies go, as when a session expires; only the known-browser cookie stays.
  await context.clearCookies();
  await context.addCookies(known);
  const login = await page.goto("/admin/login?reason=expired");
  expect(login?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByText("Your session expired. Sign in again to continue.")).toBeVisible();
  await context.close();
});

test("a tampered known-browser cookie leaves the admin hidden", async ({ browser }) => {
  const context = await browser.newContext({ storageState: STORAGE_STATE.owner });
  const page = await context.newPage();
  await page.request.get("/api/auth/session-status");
  const [known] = (await context.cookies()).filter((cookie) => cookie.name.endsWith("_known"));
  await context.clearCookies();
  await context.addCookies([{ ...known, value: `${known.value.slice(0, -2)}AA` }]);
  const login = await page.goto("/admin/login?reason=expired");
  expect(login?.status()).toBe(404);
  await context.close();
});

test("the unlock secret can be shown and hidden", async ({ page }) => {
  const { unlockPath } = adminEnv();
  await page.goto(unlockPath);
  const secret = page.getByLabel("Unlock secret");
  await secret.fill("typed-by-hand");
  await expect(secret).toHaveAttribute("type", "password");
  // The button appears only once the page's script ran, so this also proves the policy allows it.
  await page.getByRole("button", { name: "Show" }).click();
  await expect(secret).toHaveAttribute("type", "text");
  await expect(secret).toHaveValue("typed-by-hand");
  await page.getByRole("button", { name: "Hide" }).click();
  await expect(secret).toHaveAttribute("type", "password");
});

test("the session check stops while the tab is hidden and runs again on return", async ({ browser }) => {
  const context = await browser.newContext({ storageState: STORAGE_STATE.owner });
  const page = await context.newPage();
  let checks = 0;
  await page.route("**/api/auth/session-status", (route) => {
    checks += 1;
    return route.fulfill({ json: { active: true } });
  });
  await page.clock.install();
  await page.goto("/admin");
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await expect
    .poll(async () => {
      await page.clock.runFor(31_000);
      return checks;
    })
    .toBeGreaterThan(0);

  const setVisibility = (state: "hidden" | "visible") =>
    page.evaluate((value) => {
      Object.defineProperty(document, "visibilityState", { value, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    }, state);
  await setVisibility("hidden");
  const before = checks;
  await page.clock.runFor(10 * 60_000);
  expect(checks).toBe(before);
  await setVisibility("visible");
  await expect.poll(() => checks).toBe(before + 1);
  await context.close();
});
