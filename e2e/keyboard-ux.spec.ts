import { expect, test, type Locator, type Page } from "./test";

import { STORAGE_STATE } from "./helpers";

// Keyboard, focus and feedback contracts. Admin specs read only; the owner
// never changes its own password (the mismatch is rejected before any write).

/** Moves focus forward with Tab until `target` has it. Bounded, so a broken tab order fails; past the owner's whole sidebar (40 stops). */
async function tabTo(page: Page, target: Locator) {
  for (let press = 0; press < 60; press++) {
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
    // Headed Chrome sends Tab past the last control to the browser UI (document loses focus):
    // that is still not the page behind, so it counts as trapped.
    const focusInside = () =>
      page.evaluate(() => !document.hasFocus() || (document.querySelector("dialog[open]")?.contains(document.activeElement) ?? false));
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

  test("collapsed rail labels each icon on keyboard focus, beside it, then hides the label", async ({ page }) => {
    await page.goto("/admin/users");
    const rail = page.locator("#admin-rail");
    await expect(async () => {
      await page.getByRole("button", { name: "Collapse sidebar", exact: true }).click();
      await expect(page.getByRole("button", { name: "Expand sidebar", exact: true })).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 15_000 });
    const link = rail.locator("nav a[data-rail-tip]").first();
    const label = await link.getAttribute("data-rail-tip");
    await link.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab"); // keyboard focus, so :focus-visible matches
    const tip = page.locator(".rail-tip");
    await expect(tip).toHaveAttribute("data-show", "true");
    await expect(tip).toHaveText(label ?? "");
    const [tipBox, linkBox] = [await tip.boundingBox(), await link.boundingBox()];
    expect(tipBox!.x).toBeGreaterThan(linkBox!.x + linkBox!.width - 1);
    await page.keyboard.press("Escape");
    await page.locator("#admin-main").focus();
    await expect(tip).toHaveAttribute("data-show", "false");
    await page.getByRole("button", { name: "Expand sidebar", exact: true }).click();
    await expect(page.getByRole("button", { name: "Collapse sidebar", exact: true })).toBeVisible();
  });

  test("phone drawer carries the account controls and a left flick closes it", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/admin");
    const dialog = page.locator("dialog.admin-drawer");
    await expect(async () => {
      if (!(await dialog.isVisible())) await page.getByRole("button", { name: "Open navigation" }).click();
      await expect(dialog).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 15_000 });
    await expect(dialog.getByRole("button", { name: "Sign out" })).toBeAttached();
    await expect(dialog.getByRole("group", { name: "Theme" })).toBeVisible();
    // Measure only once the slide-in has settled: a box taken mid-animation sends the flick off-screen.
    await expect.poll(async () => (await dialog.boundingBox())?.x).toBe(0);
    const box = await dialog.boundingBox();
    if (!box) throw new Error("drawer has no box");
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width - 30, y);
    await page.mouse.down();
    for (const dx of [20, 60, 120, 180]) await page.mouse.move(box.x + box.width - 30 - dx, y);
    await page.mouse.up();
    await expect(dialog).toBeHidden();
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
    // Retried: a submit before hydration is lost. The server rejects a mismatch before any write.
    // Filled on every try: a failed submit resets the form (React 19), and a
    // retry with empty fields gets "Choose a stronger password." instead.
    await expect(async () => {
      await form.getByLabel("Current password", { exact: true }).fill("not-checked-on-mismatch");
      await form.getByLabel("New password", { exact: true }).fill("Aa1!aaaaaaaa");
      await form.getByLabel("Repeat the new password", { exact: true }).fill("Bb1!bbbbbbbb");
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
    const toggle = current.locator("xpath=..").getByRole("button", { name: "Show password", exact: true });
    await expect(current).toHaveAttribute("type", "password");
    // Retried: a click before hydration is lost.
    await expect(async () => {
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-pressed", "true", { timeout: 2_000 });
    }).toPass({ timeout: 15_000 });
    await expect(current).toHaveAttribute("type", "text");
    // Toggle keeps one name; state lives in aria-pressed.
    await expect(toggle).toHaveAccessibleName("Show password");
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
    const links = page.locator("header.site-header nav").getByRole("link").filter({ visible: true });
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
    const about = page.locator("header.site-header nav").getByRole("link", { name: "About", exact: true }).filter({ visible: true });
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

/** Opens the palette with the shortcut and returns its dialog and input. */
async function openPalette(page: Page) {
  await page.keyboard.press("ControlOrMeta+k");
  const dialog = page.getByRole("dialog", { name: "Command palette" });
  await expect(dialog).toBeVisible();
  const input = dialog.getByRole("combobox", { name: "Search commands" });
  await expect(input).toBeFocused();
  return { dialog, input };
}

test.describe("command palette", () => {
  test("public: ⌘K opens it, typing filters and highlights, Enter opens the first result", async ({ page }) => {
    await page.goto("/");
    const { dialog, input } = await openPalette(page);
    // Every result group shows before typing, and the first option is already the target.
    await expect(dialog.getByRole("option").first()).toHaveAttribute("aria-selected", "true");
    await input.fill("wrk");
    const first = dialog.getByRole("option").first();
    await expect(first).toHaveText(/Works/);
    await expect(first.locator("mark")).toHaveText(["W", "r", "k"]);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/works$/);
    await expect(dialog).toBeHidden();
  });

  test("public: arrows wrap, no-match says so, Escape closes and returns focus", async ({ page }) => {
    await page.goto("/");
    const trigger = page.locator("header.site-header").getByRole("button", { name: /Search/ });
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Command palette" });
    const input = dialog.getByRole("combobox");
    await expect(input).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(dialog.getByRole("option").last()).toHaveAttribute("aria-selected", "true");
    await input.fill("zzzz");
    await expect(dialog.getByRole("status")).toHaveText("No results for “zzzz”");
    await expect(dialog.getByRole("option")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test("public: the last command leads next time as Recent", async ({ page }) => {
    await page.goto("/");
    let { dialog, input } = await openPalette(page);
    await input.fill("about");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/about$/);
    ({ dialog, input } = await openPalette(page));
    const recent = dialog.getByRole("group", { name: "Recent" });
    await expect(recent.getByRole("option")).toHaveText([/About/]);
    // The first option is the target, so Enter repeats the last command.
    await expect(recent.getByRole("option").first()).toHaveAttribute("aria-selected", "true");
    await input.fill("a");
    await expect(dialog.getByRole("group", { name: "Recent" })).toHaveCount(0);
  });

  test("public: posts and projects are searchable, and a click runs the option", async ({ page }) => {
    await page.goto("/");
    const { dialog, input } = await openPalette(page);
    // Content stays out of the way until something is typed.
    await expect(dialog.getByRole("group", { name: "Posts" })).toHaveCount(0);
    await input.fill("e2e published");
    const post = dialog.getByRole("group", { name: "Posts" }).getByRole("option", { name: /E2E published post/ });
    await post.click();
    await expect(page).toHaveURL(/\/updates\/e2e-published-post$/);
  });

  test.describe("phone", () => {
    test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

    test("the header search button opens a palette that fits the screen", async ({ page }) => {
      await page.goto("/");
      await page.locator("header.site-header").getByRole("button", { name: /Search/ }).click();
      const dialog = page.getByRole("dialog", { name: "Command palette" });
      await expect(dialog).toBeVisible();
      const box = await dialog.boundingBox();
      expect(box && box.x >= 0 && box.x + box.width <= 375).toBe(true);
      await dialog.getByRole("combobox").fill("cv");
      await expect(dialog.getByRole("option").first()).toHaveText(/View CV/);
    });
  });

  test.describe("admin", () => {
    test.use({ storageState: STORAGE_STATE.owner });

    test("lists only permitted pages, grouped, and navigates", async ({ page }) => {
      await page.goto("/admin");
      const { dialog, input } = await openPalette(page);
      await expect(dialog.getByRole("group").first()).toBeVisible();
      await input.fill("leads");
      await expect(dialog.getByRole("option").first()).toHaveText(/Leads/);
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(/\/admin\/leads$/);
    });
  });

  test.describe("admin editor", () => {
    test.use({ storageState: STORAGE_STATE.editor });

    test("offers create actions the role holds, never pages it lacks", async ({ page }) => {
      await page.goto("/admin");
      const { dialog, input } = await openPalette(page);
      await input.fill("new");
      const create = dialog.getByRole("group", { name: "Create" });
      await expect(create.getByRole("option", { name: /New post/ })).toBeVisible();
      await expect(create.getByRole("option", { name: /New training entry/ })).toHaveCount(0);
      await input.fill("settings");
      await expect(dialog.getByRole("option", { name: /^Settings/ })).toHaveCount(0);
      await input.fill("new post");
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(/\/admin\/blog\/new$/);
    });
  });
});
