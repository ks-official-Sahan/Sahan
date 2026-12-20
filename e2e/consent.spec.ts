import AxeBuilder from "@axe-core/playwright";

import { CONSENT_ASK_DELAY_MS, CONSENT_COOKIE, CONSENT_MAX_AGE, CONSENT_OPEN_EVENT } from "../lib/consent";
import { waitForHydration } from "./helpers";
import { expect, test, type Page } from "./test";

// Cookie banner (components/site/consent/ConsentGate.tsx) and the data
// request form (/privacy/request). e2e/test.ts pre-seeds a choice for every
// other spec; these tests clear it to see a first visit.

const banner = (page: Page) => page.getByRole("region", { name: "Optional analytics" });

async function firstVisit(page: Page, path = "/") {
  await page.context().clearCookies({ name: CONSENT_COOKIE });
  await page.clock.install();
  await page.goto(path);
}

test.describe("cookie banner", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("waits 30s on a first visit, then offers two equal choices", async ({ page }) => {
    await firstVisit(page);
    // The installed clock still ticks in real time, so leave room for page load.
    await page.clock.fastForward(CONSENT_ASK_DELAY_MS - 10_000);
    await expect(banner(page)).toHaveCount(0);
    await page.clock.fastForward(10_000);
    await expect(banner(page)).toBeVisible();
    const deny = banner(page).getByRole("button", { name: "Essential only" });
    const allow = banner(page).getByRole("button", { name: "Allow analytics" });
    await expect(deny).toHaveClass(await allow.getAttribute("class") ?? "");
    // Non-modal: focus stays where the visitor left it.
    await expect(deny).not.toBeFocused();
    await expect(allow).not.toBeFocused();
  });

  test("scrolling halfway shows it before the timer", async ({ page }) => {
    await firstVisit(page);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(banner(page)).toBeVisible();
  });

  test("accepting is remembered for 12 months, declining for 12 hours", async ({ page, context }) => {
    for (const [button, value] of [["Allow analytics", "granted"], ["Essential only", "denied"]] as const) {
      await firstVisit(page);
      await page.clock.fastForward(CONSENT_ASK_DELAY_MS);
      const saved = page.waitForResponse((r) => r.url().endsWith("/api/consent") && r.status() === 204);
      await banner(page).getByRole("button", { name: button }).click();
      await saved;
      await expect(banner(page)).toHaveCount(0);
      const cookie = (await context.cookies()).find((c) => c.name === CONSENT_COOKIE);
      expect(cookie?.value).toBe(value);
      const lifetime = cookie!.expires - Date.now() / 1000;
      expect(lifetime).toBeGreaterThan(CONSENT_MAX_AGE[value] - 120);
      expect(lifetime).toBeLessThanOrEqual(CONSENT_MAX_AGE[value] + 120);
      // A stored choice means no banner on the next page, however long they stay.
      await page.goto("/about");
      await page.clock.fastForward(CONSENT_ASK_DELAY_MS * 2);
      await expect(banner(page)).toHaveCount(0);
    }
  });

  test("a slow earlier write never overrides a later choice", async ({ page, context }) => {
    await firstVisit(page);
    await page.clock.fastForward(CONSENT_ASK_DELAY_MS);
    // Hold the "granted" POST until "denied" has been clicked.
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/api/consent", async (route) => {
      if (route.request().postDataJSON()?.choice === "granted") await held;
      await route.continue();
    });
    await banner(page).getByRole("button", { name: "Allow analytics" }).click();
    await page.evaluate((event) => window.dispatchEvent(new Event(event)), CONSENT_OPEN_EVENT);
    const denied = page.waitForResponse((r) => r.url().endsWith("/api/consent") && r.request().postDataJSON()?.choice === "denied");
    await banner(page).getByRole("button", { name: "Essential only" }).click();
    release();
    await denied;
    await expect.poll(async () => (await context.cookies()).find((c) => c.name === CONSENT_COOKIE)?.value).toBe("denied");
  });

  test("withdrawing in one tab reloads the others that had analytics allowed", async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: CONSENT_COOKIE, value: "granted", url: baseURL }]);
    await page.goto("/");
    await waitForHydration(page, "footer");
    const other = await context.newPage();
    await other.goto("/about");
    await waitForHydration(other, "footer");
    const reloaded = page.waitForEvent("load");
    await other.getByRole("navigation", { name: "Legal" }).getByRole("button", { name: "Cookie settings" }).click();
    await banner(other).getByRole("button", { name: "Essential only" }).click();
    await reloaded;
    await other.close();
  });

  test("the footer's Cookie settings reopens it with the current choice", async ({ page }) => {
    await page.goto("/");
    await waitForHydration(page, "footer");
    await page.getByRole("navigation", { name: "Legal" }).getByRole("button", { name: "Cookie settings" }).click();
    await expect(banner(page)).toBeVisible();
    await expect(banner(page).getByText("Current choice: essential only.")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(banner(page)).toBeVisible();
    await banner(page).getByRole("button", { name: "Essential only" }).focus();
    await page.keyboard.press("Escape");
    await expect(banner(page)).toHaveCount(0);
  });

  test("has no axe violations in light and dark", async ({ page }) => {
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await firstVisit(page);
      await page.clock.fastForward(CONSENT_ASK_DELAY_MS);
      await expect(banner(page)).toBeVisible();
      const results = await new AxeBuilder({ page }).include(".consent-banner").analyze();
      expect(results.violations, scheme).toEqual([]);
    }
  });

  test("the consent API accepts only a known choice", async ({ request, baseURL }) => {
    const bad = await request.post("/api/consent", { data: { choice: "maybe" }, headers: { origin: baseURL! } });
    expect(bad.status()).toBe(400);
    const foreign = await request.post("/api/consent", { data: { choice: "granted" }, headers: { origin: "https://evil.example" } });
    expect(foreign.status()).toBe(403);
    // Server-set, so Safari keeps the full 12 months (it caps script-set cookies at 7 days).
    const ok = await request.post("/api/consent", { data: { choice: "granted" }, headers: { origin: baseURL! } });
    expect(ok.status()).toBe(204);
    expect(ok.headers()["set-cookie"]).toContain(`${CONSENT_COOKIE}=granted; Max-Age=${CONSENT_MAX_AGE.granted}`);
  });
});

test.describe("data request form", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("validates before posting and links from the privacy policy", async ({ page }) => {
    let posted = false;
    page.on("request", (r) => {
      if (r.url().endsWith("/api/privacy-request") && r.method() === "POST") posted = true;
    });
    await page.goto("/privacy");
    await page.getByRole("main").getByRole("link", { name: /request form|ask about your data/i }).first().click();
    await expect(page).toHaveURL(/\/privacy\/request$/);
    await expect(page.getByRole("heading", { level: 1, name: "Ask about your data" })).toBeVisible();
    await waitForHydration(page, 'form input[name="name"]');
    await page.getByRole("textbox", { name: /^Email/ }).fill("not-an-email");
    await page.getByRole("button", { name: "Send request" }).click();
    await expect(page.getByText("Your name is required.")).toBeVisible();
    await expect(page.getByText("Enter a valid email.")).toBeVisible();
    await expect(page.getByText("Choose what you need.")).toBeVisible();
    await expect(page.getByLabel("Name", { exact: true })).toBeFocused();
    expect(posted).toBe(false);
  });

  test("the API refuses the wrong content type, a foreign origin and bad fields", async ({ request, baseURL }) => {
    const form = await request.post("/api/privacy-request", { multipart: { name: "x" }, headers: { origin: baseURL! } });
    expect(form.status()).toBe(415);
    const foreign = await request.post("/api/privacy-request", { data: { name: "x" }, headers: { origin: "https://evil.example" } });
    expect(foreign.status()).toBe(403);
    const bad = await request.post("/api/privacy-request", { data: { name: "", email: "nope", kind: "x", token: "t" }, headers: { origin: baseURL! } });
    expect(bad.status()).toBe(400);
    const body = (await bad.json()) as { fields?: Record<string, string> };
    expect(Object.keys(body.fields ?? {})).toEqual(expect.arrayContaining(["name", "email", "kind"]));
  });
});
