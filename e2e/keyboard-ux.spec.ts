import { expect, test, type Locator, type Page } from "./test";

import { STORAGE_STATE } from "./helpers";

// Keyboard, focus and feedback contracts. Admin specs read only; the owner
// never changes its own password (the mismatch is rejected before any write).

/** Moves focus forward with Tab until `target` has it. Bounded, so a broken tab order fails. */
async function tabTo(page: Page, target: Locator) {
  for (let press = 0; press < 40; press++) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  await expect(target).toBeFocused();
}

test.describe("admin keyboard contract (owner)", () => {
  test.use({ storageState: STORAGE_STATE.owner });

  test("manage sheet: focus moves in, stays trapped, Escape closes and returns focus", async ({ page }) => {
    await page.goto("/admin/users?q=editor%40e2e.test");
    const opener = page.getByRole("row").filter({ hasText: "editor@e2e.test" }).getByRole("button", { name: /^Manage/ });
    const dialog = page.getByRole("dialog");
    // Retried: an Enter before hydration is lost.
    await expect(async () => {
      // Never press again once open: the modal makes the opener inert.
      if (!(await dialog.isVisible())) {
        await opener.focus();
        await page.keyboard.press("Enter");
      }
      await expect(dialog).toBeVisible({ timeout: 5_000 });
    }).toPass({ timeout: 30_000 });
    // A native <dialog> has implicit role=dialog but no attribute, so match dialog[open].
    const focusInside = () => page.evaluate(() => document.querySelector("dialog[open]")?.contains(document.activeElement) ?? false);
    await expect.poll(focusInside).toBe(true);
    for (let press = 0; press < 15; press++) {
      await page.keyboard.press("Tab");
      expect(await focusInside()).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    // Focus returns to the button that opened the sheet.
    await expect(opener).toBeFocused();
  });

  test("sidebar collapse toggle flips aria-expanded and survives a reload", async ({ page }) => {
    await page.goto("/admin/users");
    const toggle = page.getByRole("button", { name: "Collapse sidebar", exact: true });
    // Retried: a click before hydration is lost.
    await expect(async () => {
      await toggle.click();
      await expect(page.getByRole("button", { name: "Expand sidebar", exact: true })).toHaveAttribute("aria-expanded", "false", { timeout: 2_000 });
    }).toPass({ timeout: 15_000 });
    // The cookie is read by the server layout, so the reloaded page starts collapsed.
    await page.reload();
    await expect(page.getByRole("button", { name: "Expand sidebar", exact: true })).toHaveAttribute("aria-expanded", "false");
    // Restore the default for the next run.
    await page.getByRole("button", { name: "Expand sidebar", exact: true }).click();
    await expect(page.getByRole("button", { name: "Collapse sidebar", exact: true })).toHaveAttribute("aria-expanded", "true");
  });

  test("theme buttons set aria-pressed and the html class, and persist across reload", async ({ page }) => {
    await page.goto("/admin/users");
    const group = page.getByRole("group", { name: "Theme", exact: true });
    const pressed = group.locator('button[aria-pressed="true"]');
    await expect(pressed).toHaveCount(1);
    const originalLabel = await pressed.getAttribute("aria-label");
    const light = group.getByRole("button", { name: "Light theme", exact: true });
    try {
      await expect(async () => {
        await light.click();
        await expect(light).toHaveAttribute("aria-pressed", "true", { timeout: 2_000 });
      }).toPass({ timeout: 15_000 });
      // next-themes uses attribute="class" on <html>.
      await expect(page.locator("html")).toHaveClass(/\blight\b/);
      await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
      await page.reload();
      await expect(light).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator("html")).toHaveClass(/\blight\b/);
    } finally {
      // Restore the theme that was selected before the test.
      if (originalLabel) await group.getByRole("button", { name: originalLabel, exact: true }).click();
    }
  });

  test("account password form: mismatch is announced and the field is marked invalid", async ({ page }) => {
    await page.goto("/admin/account");
    const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Change password", exact: true }) });
    await form.getByLabel("Current password", { exact: true }).fill("not-checked-on-mismatch");
    await form.getByLabel("New password", { exact: true }).fill("Aa1!aaaaaaaa");
    await form.getByLabel("Repeat the new password", { exact: true }).fill("Bb1!bbbbbbbb");
    // Retried: a submit before hydration is lost. The server rejects a mismatch before any write.
    await expect(async () => {
      await form.getByRole("button", { name: "Change password", exact: true }).click();
      await expect(form.getByRole("alert")).toContainText("The two new passwords differ.", { timeout: 2_000 });
    }).toPass({ timeout: 15_000 });
    const confirm = form.locator('input[name="confirm"]');
    await expect(confirm).toHaveAttribute("aria-invalid", "true");
    // aria-describedby must resolve to this field's own error text (PasswordField).
    await expect(confirm).toHaveAccessibleDescription(/Does not match\./);
    await expect(form.getByText("Does not match.")).toBeVisible();
  });

  test("show password button toggles the input type and its pressed state", async ({ page }) => {
    await page.goto("/admin/account");
    const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Change password", exact: true }) });
    const current = form.getByLabel("Current password", { exact: true });
    // The toggle is the button in the same wrapper as the input.
    const toggle = current.locator("xpath=..").getByRole("button", { name: /^(Show|Hide) password$/ });
    await expect(current).toHaveAttribute("type", "password");
    // Retried: a click before hydration is lost.
    await expect(async () => {
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-pressed", "true", { timeout: 2_000 });
    }).toPass({ timeout: 15_000 });
    await expect(current).toHaveAttribute("type", "text");
    await expect(toggle).toHaveAccessibleName("Hide password");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(current).toHaveAttribute("type", "password");
    await expect(toggle).toHaveAccessibleName("Show password");
  });

  test("admin 404 shows the not-found heading and its back link is reachable by Tab", async ({ page }) => {
    await page.goto("/admin/this-does-not-exist");
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
    const back = page.getByRole("link", { name: "Back to dashboard", exact: true });
    await expect(back).toHaveAttribute("href", "/admin");
    await tabTo(page, back);
  });
});

test.describe("public keyboard and feedback", () => {
  test("header links are reachable by Tab, each with a visible focus indicator", async ({ page }) => {
    await page.goto("/");
    // Desktop and tablet blocks both render; only the visible links are in the tab order.
    const links = page.locator("nav").first().getByRole("link").filter({ visible: true });
    const count = await links.count();
    expect(count).toBeGreaterThanOrEqual(4);
    for (let index = 0; index < count; index++) {
      await tabTo(page, links.nth(index));
      const hasRing = await page.evaluate(() => {
        const style = getComputedStyle(document.activeElement as Element);
        return style.outlineStyle !== "none" || style.boxShadow !== "none";
      });
      expect(hasRing).toBe(true);
    }
  });

  test("Enter on the focused About link navigates to /about", async ({ page }) => {
    await page.goto("/");
    const about = page.locator("nav").first().getByRole("link", { name: "About", exact: true }).filter({ visible: true });
    await tabTo(page, about);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/about$/);
  });

  test("empty contact submit shows field errors and focuses the first invalid field", async ({ page }) => {
    await page.goto("/contact");
    const form = page.locator("form").filter({ has: page.locator('input[name="name"]') });
    const name = form.locator('input[name="name"]');
    // Retried: a submit before hydration is not prevented. Validation runs before any network call.
    await expect(async () => {
      await form.locator('button[type="submit"]').click();
      await expect(name).toBeFocused({ timeout: 2_000 });
    }).toPass({ timeout: 15_000 });
    await expect(name).toHaveAttribute("aria-invalid", "true");
    await expect(form.locator('[id$="-name-error"]')).toBeVisible();
    await expect(form.locator('input[name="email"]')).toHaveAttribute("aria-invalid", "true");
  });
});

test.describe("reduced motion, dark scheme", () => {
  test.use({ colorScheme: "dark", reducedMotion: "reduce" });

  test("home loads with no console errors and the h1 is visible at full opacity at once", async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await page.goto("/");
    const heading = page.getByRole("heading", { level: 1 }).filter({ visible: true });
    await expect(heading).toBeVisible();
    expect(await heading.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
    expect(errors).toEqual([]);
  });
});
