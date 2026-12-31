// Feedback invites: the admin makes a link, the person sees their own form,
// and a dead or forged link never opens it. The form's person check fails
// closed in e2e, so using a link up is covered by lib/feedback/invites.db.test.ts.
import AxeBuilder from "@axe-core/playwright";

import { expect, test } from "./test";

import { STORAGE_STATE, acceptConfirm, expectAdminNotFound, waitForHydration } from "./helpers";

const PATH = "/admin/feedback/invites";

test.describe("invites", () => {
  test.use({ storageState: STORAGE_STATE.owner });

  test("create, open, renew and revoke a link", async ({ page, browser }) => {
    test.slow();
    const name = `Invitee ${Date.now().toString(36)}`;
    const email = `${name.replace(" ", "-").toLowerCase()}@e2e.test`;

    await page.goto(PATH);
    await waitForHydration(page, 'form input[name="name"]');
    await page.getByRole("button", { name: "Create invite" }).click();
    await expect(page.getByText("Enter their name.")).toBeVisible();

    await page.getByLabel("Name", { exact: true }).fill(name);
    await page.getByLabel("Email (optional)").fill(email);
    await page.getByLabel("Note (optional)").fill("Loved building your <b>booking</b> site.");
    await page.getByRole("button", { name: "Create invite" }).click();
    const linkField = page.getByLabel("Invite link", { exact: true });
    await expect(linkField).toBeVisible({ timeout: 15_000 });
    const first = new URL(await linkField.inputValue()).pathname;
    expect(first).toMatch(/^\/f\/[\w-]+\.[\w-]+$/);

    const visitor = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const guest = await visitor.newPage();
    const counted: string[] = [];
    guest.on("request", (request) => {
      if (request.method() === "POST" && (request.postData() ?? "").includes("/f/")) counted.push(request.url());
    });
    // Twice: opening a link never uses it up.
    for (const _ of [1, 2]) {
      const response = await guest.goto(first);
      expect(response?.status()).toBe(200);
      expect(response?.headers()["x-robots-tag"]).toContain("noindex");
      expect(response?.headers()["referrer-policy"]).toBe("strict-origin");
      await expect(guest.getByRole("heading", { level: 1, name: `Hi ${name}, how was it working together?` })).toBeVisible();
    }
    await expect(guest.getByText("Loved building your <b>booking</b> site.")).toBeVisible();
    await expect(guest.getByLabel("Name", { exact: true })).toHaveValue(name);
    await expect(guest.getByRole("textbox", { name: /^Email/ })).toHaveValue(email);
    const axe = await new AxeBuilder({ page: guest }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(axe.violations.map(({ id }) => id)).toEqual([]);
    expect(counted).toEqual([]);

    const row = page.getByRole("row").filter({ hasText: name });
    await expect(row.getByText("Open", { exact: true }).first()).toBeAttached();
    await row.getByRole("button", { name: "New link" }).click();
    await acceptConfirm(page);
    const renewed = page.getByRole("textbox", { name: `New link for ${name}` });
    await expect(renewed).toBeVisible({ timeout: 15_000 });
    const second = new URL(await renewed.inputValue()).pathname;
    expect(second).not.toBe(first);
    await guest.goto(first);
    await expect(guest.getByRole("heading", { level: 1, name: "This link no longer works." })).toBeVisible();
    await expect(guest.getByRole("link", { name: "Share your feedback" })).toHaveAttribute("href", "/feedback#share");
    await guest.goto(second);
    await expect(guest.getByRole("heading", { level: 1, name: new RegExp(name) })).toBeVisible();

    await row.getByRole("button", { name: "Revoke" }).click();
    await acceptConfirm(page);
    await expect(row.getByText("Revoked", { exact: true }).first()).toBeAttached({ timeout: 15_000 });
    await guest.goto(second);
    await expect(guest.getByRole("heading", { level: 1, name: "This link no longer works." })).toBeVisible();
    await visitor.close();
  });
});

test("a forged link is a real 404", async ({ request }) => {
  expect((await request.get("/f/AAAAAAAAAAAAAAAAAAAAAA.AAAAAAAAAAA")).status()).toBe(404);
  expect((await request.get("/f/nonsense")).status()).toBe(404);
});

test.describe("manager", () => {
  test.use({ storageState: STORAGE_STATE.manager });
  test("may read Feedback but not invite", async ({ page }) => {
    await expectAdminNotFound(page, PATH);
    await page.goto("/admin/feedback");
    await expect(page.getByRole("heading", { level: 1, name: "Feedback" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Invites" })).toHaveCount(0);
  });
});
