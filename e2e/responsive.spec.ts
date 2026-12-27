/**
 * Responsive and touch behaviour of the public site and the sign-in screens, read-only.
 * Every tap is a real one (never `force`), so Playwright's own hit test fails when
 * something invisible lies on top of a control.
 */
import AxeBuilder from "@axe-core/playwright";

import { E2E_POSTS, E2E_ROWS } from "./data";
import { STORAGE_STATE, unlock } from "./helpers";
import { expect, test, type Locator, type Page } from "./test";

const PHONE = { width: 390, height: 844 };
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
// Smallest phone, the step where the header gains its button, tablet, laptop, wide screen.
const WIDTHS = [320, 480, 768, 1024, 1280, 1920] as const;
const ROUTES = ["/", "/about", "/contact", "/cv", "/feedback", "/privacy", "/privacy/request", "/cookies", "/terms", "/refunds", "/works", "/updates", `/updates/${E2E_POSTS.published.slug}`] as const;

// The AI pages keep their own specs; these are the panel's lists, forms and settings.
const ADMIN_ROUTES = ["", "/account", "/ai", "/ai/activity", "/ai/blog", "/ai/chains", "/ai/history", "/ai/providers", "/ai/topics", "/audit", "/backups", "/blog", "/blog/new", "/chatbot", "/content", "/emails", "/feedback", "/leads", "/media/accounts", "/media/chain", "/media/moves", `/media/moves/${E2E_ROWS.mediaMove.id}`, "/media", "/media/library", "/monitoring", "/roles", "/sessions", "/settings", "/trash", "/users", "/webhooks", "/api-clients", "/works/projects", "/works/projects/new", "/works/skills"] as const;

/**
 * Visible controls whose centre is covered by something that is not theirs. `root` limits the
 * check to one layer; controls scrolled out of view are skipped, since nobody can tap them yet.
 */
function coveredControls(page: Page, root: string): Promise<string[]> {
  return page.evaluate((scope) => {
    const out: string[] = [];
    const layer = (node: Element | null): Element | null => (!node || node === document.body ? null : /fixed|sticky/.test(getComputedStyle(node).position) ? node : layer(node.parentElement));
    // Scrolled out of its own list or panel, so not on screen even though its box says so.
    const clipped = (el: Element, x: number, y: number) => {
      for (let box = el.parentElement; box && box !== document.body; box = box.parentElement) {
        const { left, right, top, bottom } = box.getBoundingClientRect();
        if (getComputedStyle(box).overflow !== "visible" && (x < left || x > right || y < top || y > bottom)) return true;
      }
      return false;
    };
    for (const el of document.querySelectorAll(`:is(${scope}) :is(a[href], button, [role=radio], input:not([type=hidden]), select, textarea)`)) {
      if (el.closest("[inert]") || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      const box = el.getBoundingClientRect();
      if (box.width <= 1 || box.height <= 1) continue; // sr-only until focused
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      // A point in the last pixel rounds to off screen, where elementFromPoint finds nothing.
      if (x < 0 || y < 0 || x >= innerWidth - 1 || y >= innerHeight - 1 || clipped(el, x, y)) continue;
      const top = document.elementFromPoint(x, y);
      if (top && (el.contains(top) || top.contains(el) || top.closest("label")?.contains(el))) continue;
      // Page content under a floating button is reached by scrolling it clear.
      if (top && layer(top) && !layer(el)) continue;
      const name = (node: Element | null) => (node ? `${node.tagName.toLowerCase()} "${(node.getAttribute("aria-label") ?? node.textContent ?? "").trim().slice(0, 30)}"` : "nothing");
      out.push(`${name(el)} is under ${name(top?.closest("button, a, nav, header, div") ?? null)}`);
    }
    return out;
  }, root);
}

/** What makes the page wider than the screen; content clipped or scrolled by an ancestor does not. */
function pageOverflow(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth <= width + 1) return [];
    const clipped = (el: Element) => {
      for (let box = el.parentElement; box && box !== document.body; box = box.parentElement) if (getComputedStyle(box).overflowX !== "visible") return true;
      return false;
    };
    const wide = [...document.body.querySelectorAll("*")].filter((el) => el.getBoundingClientRect().right > width + 1 && !clipped(el)).slice(0, 4);
    return [`page is ${document.documentElement.scrollWidth}px wide on ${width}px`, ...wide.map((el) => `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)}`)];
  });
}

async function openDrawer(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: "Open navigation" }).tap();
  const drawer = page.locator("#mobile-nav-drawer");
  await expect(drawer).not.toHaveAttribute("inert", "");
  // The rows slide in: measure and tap once they have arrived.
  await expect.poll(() => drawer.evaluate((el) => el.getAnimations({ subtree: true }).filter((a) => a instanceof CSSTransition).length)).toBe(0);
  return drawer;
}

test.describe("menu drawer on a touch screen", () => {
  test.use({ viewport: PHONE, hasTouch: true, isMobile: true });

  // Regression: the faded-out header stayed on top of the drawer and took its taps, so the
  // theme buttons did nothing or opened the search palette.
  for (const width of [320, 390, 480, 768, 1023]) {
    for (const scrolled of [false, true]) {
      test(`theme buttons answer a tap at ${width}px, ${scrolled ? "scrolled" : "at the top"}`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 });
        await page.goto("/");
        if (scrolled) {
          await page.evaluate(() => window.scrollTo({ top: 900, behavior: "instant" }));
          await expect(page.locator(".site-header")).toHaveAttribute("data-compact", "true");
        }
        const drawer = await openDrawer(page);
        expect(await coveredControls(page, "#mobile-nav-drawer")).toEqual([]);
        for (const [name, cls] of [["Dark theme", /\bdark\b/], ["Light theme", /\blight\b/]] as const) {
          await drawer.getByRole("radio", { name }).tap();
          await expect(drawer.getByRole("radio", { name })).toBeChecked();
          await expect(page.locator("html")).toHaveClass(cls);
        }
        await expect(page.locator("dialog.command-palette")).not.toHaveAttribute("open", "");
        await drawer.getByRole("button", { name: "Close navigation" }).tap();
        await expect(drawer).toHaveAttribute("inert", "");
      });
    }
  }

  test("the hidden header cannot be reached while the drawer is open", async ({ page }) => {
    await page.goto("/");
    await openDrawer(page);
    await expect(page.locator("header.site-header")).toHaveAttribute("inert", "");
    await page.keyboard.press("Escape");
    await expect(page.locator("header.site-header")).not.toHaveAttribute("inert", "");
    await expect(page.getByRole("button", { name: "Open navigation" })).toBeFocused();
  });

  test("following a link closes the drawer and frees the page", async ({ page }) => {
    await page.goto("/");
    const drawer = await openDrawer(page);
    await drawer.getByRole("link", { name: "Works", exact: true }).tap();
    await expect(page).toHaveURL(/\/works$/);
    await expect(drawer).toHaveAttribute("inert", "");
    await expect(page.locator("html")).not.toHaveAttribute("data-nav-open", "");
    await expect(page.locator(".site-page")).not.toHaveAttribute("inert", "");
    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator("header.site-header")).not.toHaveAttribute("inert", "");
    await expect(drawer).toHaveAttribute("inert", "");
  });

  test("growing past the menu breakpoint closes the drawer", async ({ page }) => {
    await page.goto("/");
    const drawer = await openDrawer(page);
    await page.setViewportSize({ width: 1280, height: 844 });
    await expect(drawer).toHaveAttribute("inert", "");
    await expect(page.locator("html")).not.toHaveAttribute("data-nav-open", "");
  });
});

test.describe("open cookie banner", () => {
  for (const width of [320, 390, 640, 768, 1024, 1280]) {
    test(`the footer links scroll clear of it at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto("/contact");
      await page.getByRole("button", { name: "Cookie settings" }).click();
      const banner = page.getByRole("region", { name: "Optional analytics" });
      await expect(banner).toBeVisible();
      await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
      const legal = await page.getByRole("navigation", { name: "Legal" }).boundingBox();
      const top = (await banner.boundingBox())!.y;
      expect(legal!.y + legal!.height).toBeLessThanOrEqual(top);

      // Arriving by keyboard from above lands clear of it too.
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
      const link = page.getByRole("navigation", { name: "Legal" }).getByRole("link").first();
      await link.focus();
      await expect.poll(async () => { const box = (await link.boundingBox())!; return box.y + box.height; }).toBeLessThanOrEqual(top);
    });
  }
});

test.describe("home toolbox", () => {
  const rows = (page: Page) => page.locator("#toolbox [data-marquee]");
  const offset = (row: Locator) => row.locator(".animate-marquee").first().evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m41);

  for (const width of [390, 1280]) {
    test(`every row is one moving line with its own controls at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto("/");
      const groups = await page.locator("#toolbox h3").count();
      expect(groups).toBeGreaterThan(0);
      await expect(rows(page)).toHaveCount(groups);
      for (const row of await rows(page).all()) {
        await expect(row.locator(".animate-marquee").first()).toHaveCSS("animation-name", "marquee");
        // One line, and the copies always fill the row: no gap can scroll into view.
        const fit = await row.locator(".animate-marquee").evaluateAll((copies) => {
          const viewport = copies[0].parentElement!;
          return { lines: viewport.clientHeight / copies[0].firstElementChild!.clientHeight, spare: (copies.length - 1) * copies[0].clientWidth - viewport.clientWidth };
        });
        expect(fit.lines).toBeLessThan(1.5);
        expect(fit.spare).toBeGreaterThanOrEqual(0);
        for (const name of ["Scroll back", "Scroll forward"]) {
          const box = (await row.getByRole("button", { name }).boundingBox())!;
          expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(24);
        }
        await expect(row.getByRole("checkbox", { name: "Pause scrolling" })).toHaveCount(1);
      }
    });
  }

  test("a row follows a drag, and its buttons move a paused row", async ({ page }) => {
    await page.goto("/");
    const row = rows(page).first();
    await row.scrollIntoViewIfNeeded();
    const pause = row.getByRole("checkbox", { name: "Pause scrolling" });
    await pause.press("Space");
    await expect(row.locator(".animate-marquee").first()).toHaveCSS("animation-play-state", "paused");

    const line = (await row.locator(".animate-marquee").first().locator("..").boundingBox())!;
    const y = line.y + line.height / 2;
    const width = await row.locator(".animate-marquee").first().evaluate((el) => el.clientWidth);
    // Positions repeat every copy, so distances are compared modulo one copy.
    const moved = (from: number, to: number) => Math.min(Math.abs(to - from), width - Math.abs(to - from));

    const before = await offset(row);
    await page.mouse.move(line.x + 200, y);
    await page.mouse.down();
    await page.mouse.move(line.x + 120, y, { steps: 6 });
    await page.waitForTimeout(200); // held still: letting go adds no glide
    await page.mouse.up();
    const dragged = await offset(row);
    expect(moved(before, dragged)).toBeGreaterThan(60);
    expect(moved(before, dragged)).toBeLessThan(100);

    await row.getByRole("button", { name: "Scroll forward" }).click();
    await expect.poll(async () => moved(dragged, await offset(row))).toBeGreaterThan(60);
    await expect(pause).toBeChecked();
  });

  test("a press released just outside a row lets it go", async ({ page }) => {
    await page.goto("/");
    const row = rows(page).first();
    await row.scrollIntoViewIfNeeded();
    const copy = row.locator(".animate-marquee").first();
    const line = (await copy.locator("..").boundingBox())!;
    await page.mouse.move(line.x + 200, line.y + 2);
    await page.mouse.down();
    await expect(copy).toHaveCSS("animation-play-state", "paused");
    await page.mouse.move(line.x + 200, line.y - 3); // less than a drag, so not captured
    await page.mouse.up();
    await expect(copy).toHaveCSS("animation-play-state", "running");
  });

  test("a row keeps drifting under the cursor and follows a sideways wheel, not a vertical one", async ({ page }) => {
    await page.goto("/");
    const row = rows(page).first();
    await row.scrollIntoViewIfNeeded();
    const copy = row.locator(".animate-marquee").first();
    const line = (await copy.locator("..").boundingBox())!;
    await page.mouse.move(line.x + 200, line.y + line.height / 2);
    await expect(copy).toHaveCSS("animation-play-state", "running");
    const start = await offset(row);
    await expect.poll(() => offset(row)).not.toBe(start);

    // Paused, so only the wheel can move it.
    await row.getByRole("checkbox", { name: "Pause scrolling" }).press("Space");
    await expect(copy).toHaveCSS("animation-play-state", "paused");
    const width = await copy.evaluate((el) => el.clientWidth);
    const before = await offset(row);
    await page.mouse.wheel(90, 0);
    await expect.poll(async () => { const d = Math.abs((await offset(row)) - before); return Math.round(Math.min(d, width - d) / 10); }).toBeGreaterThanOrEqual(8);

    const after = await offset(row);
    const scrolled = await page.evaluate(() => window.scrollY);
    await page.mouse.wheel(0, 120);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(scrolled);
    expect(Math.abs((await offset(row)) - after)).toBeLessThan(1);
  });
});

test.describe("home toolbox, reduced motion", () => {
  test.use({ viewport: PHONE, contextOptions: { reducedMotion: "reduce" } });

  test("chips wrap in place and nothing moves", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("#toolbox ul").first()).toBeVisible();
    await expect(page.locator("#toolbox .animate-marquee").first()).toBeHidden();
  });
});

test.describe("about skill picker", () => {
  test.use({ viewport: PHONE, hasTouch: true, isMobile: true });

  // Regression: the copies that make the strip loop are inert, so every second icon ignored taps.
  test("an icon in a repeated copy selects its skill", async ({ page }) => {
    await page.goto("/about");
    const strip = page.locator("#skills [data-marquee]").filter({ has: page.locator(".animate-marquee-vertical") }).first();
    await strip.scrollIntoViewIfNeeded();
    await strip.getByRole("checkbox", { name: "Pause scrolling" }).press("Space");
    // Bring the second copy's first icon to 24px below the edge, then tap it where it is drawn.
    await strip.locator(".animate-marquee-vertical").evaluateAll((copies: HTMLElement[]) => {
      const loop = copies[1].offsetTop - copies[0].offsetTop;
      const total = Number(copies[0].getAnimations()[0].effect!.getComputedTiming().duration);
      for (const copy of copies) copy.getAnimations()[0].currentTime = total * (1 - 24 / loop);
    });
    const target = await strip.evaluate((root) => {
      const frame = root.getBoundingClientRect();
      const icon = [...root.querySelectorAll<HTMLElement>("[inert] button")].find((el) => {
        const box = el.getBoundingClientRect();
        return box.top > frame.top + 4 && box.bottom < frame.bottom - 4 && (box.bottom < frame.top + frame.height / 2 - 20 || box.top > frame.top + frame.height / 2 + 20);
      })!;
      const box = icon.getBoundingClientRect();
      return { name: icon.getAttribute("aria-label")!, x: box.x + box.width / 2, y: box.y + box.height / 2 };
    });
    await page.touchscreen.tap(target.x, target.y);
    await expect(strip.locator("button[aria-pressed=true]").first()).toHaveAttribute("aria-label", target.name);
  });
});

test.describe("about skill picker, moving the page", () => {
  test.use({ viewport: PHONE, hasTouch: true, isMobile: true });

  const strip = (page: Page) => page.locator("#skills [data-marquee]").filter({ has: page.locator(".animate-marquee-vertical") }).first();

  test("a swipe up over the icons scrolls the page", async ({ page }) => {
    await page.goto("/about");
    await strip(page).evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
    const box = (await strip(page).boundingBox())!;
    const before = await page.evaluate(() => window.scrollY);
    const cdp = await page.context().newCDPSession(page);
    // Step by step: Input.synthesizeScrollGesture moved nothing on the Linux CI runner.
    const x = box.x + 20;
    const y = box.y + box.height / 2 + 40;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let up = 25; up <= 250; up += 25) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - up }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before + 100);
  });

  test("every icon can be reached under reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/about");
    const last = strip(page).locator("[data-copy]").first().getByRole("button").last();
    await last.tap();
    await expect(last).toHaveAttribute("aria-pressed", "true");
    await expect(last).toBeInViewport({ ratio: 1 });
  });
});

test.describe("about skill grid", () => {
  const openGrid = async (page: Page) => {
    await page.goto("/about");
    await page.getByRole("group", { name: "Skill layout" }).getByRole("button", { name: "Grid" }).click();
    const drum = page.getByRole("region", { name: "All skills" });
    await expect(drum).toBeVisible();
    await drum.scrollIntoViewIfNeeded();
    return drum;
  };

  for (const [width, columns] of [[320, 3], [390, 3], [768, 4], [1280, 6]] as const) {
    test(`fits one screen in ${columns} columns at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      const drum = await openGrid(page);
      expect((await drum.boundingBox())!.height).toBeLessThanOrEqual(480);
      const firstRow = await drum.getByRole("list").first().getByRole("listitem").evaluateAll((items) => items.filter((el) => (el as HTMLElement).offsetTop === (items[0] as HTMLElement).offsetTop).length);
      expect(firstRow).toBe(columns);
      // Names are readable without hover, and never cut off.
      const cut = await drum.getByRole("listitem").evaluateAll((items) => items.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent));
      expect(cut).toEqual([]);
      expect(await pageOverflow(page)).toEqual([]);
    });
  }

  test("turns with the buttons, the keyboard and a mouse drag, and passes axe", async ({ page }) => {
    await page.setViewportSize(PHONE);
    const drum = await openGrid(page);
    const top = () => drum.evaluate((el) => el.scrollTop);
    const section = page.locator("#skills");
    const back = section.getByRole("button", { name: "Previous skills" });
    const next = section.getByRole("button", { name: "Next skills" });
    await expect(back).toBeDisabled();
    await next.click();
    await expect.poll(top).toBeGreaterThan(50);
    await expect(back).toBeEnabled();

    await drum.focus();
    await page.keyboard.press("End");
    await expect(next).toBeDisabled();
    await page.keyboard.press("Home");
    await expect(back).toBeDisabled();

    const box = (await drum.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height - 60);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + 60, { steps: 8 });
    await page.mouse.up();
    await expect.poll(top).toBeGreaterThan(100);

    // Contrast is judged on the front of the drum: rows at its edges fade as they turn away.
    await drum.evaluate((el) => el.getAnimations({ subtree: true }).forEach((animation) => animation.cancel()));
    const results = await new AxeBuilder({ page }).include("#skills").withTags(WCAG_TAGS).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
  });

  test("lies flat under reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const drum = await openGrid(page);
    expect(await drum.getByRole("listitem").evaluateAll((items) => items.filter((el) => el.getAnimations().length > 0 || getComputedStyle(el).transform !== "none").length)).toBe(0);
  });
});

test.describe("every width", () => {
  for (const path of ROUTES) {
    test(`${path} fits and keeps its controls uncovered from 320 to 1920px`, async ({ page }) => {
      test.slow(); // six layouts of a full page in one test: one load, not six
      await page.goto(path);
      await expect(page.locator("main").first()).toBeVisible();
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 800 });
        expect.soft(await pageOverflow(page), `overflow at ${width}px`).toEqual([]);
        // Polled: the header and the chat button ease into their new place.
        await expect.soft.poll(() => coveredControls(page, "header, main, .floating-audio"), { message: `covered at ${width}px` }).toEqual([]);
      }
    });
  }

  test("sign-in screens fit from 320 to 1920px", async ({ page }) => {
    await unlock(page);
    for (const path of ["/admin/login", "/admin/forgot-password"]) {
      await page.goto(path);
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 700 });
        expect.soft(await pageOverflow(page), `${path} at ${width}px`).toEqual([]);
        await expect.soft.poll(() => coveredControls(page, "main"), { message: `${path} covered at ${width}px` }).toEqual([]);
      }
    }
  });
});

test.describe("admin, every width", () => {
  test.use({ storageState: STORAGE_STATE.owner });

  for (const path of ADMIN_ROUTES) {
    test(`/admin${path} fits and keeps its controls uncovered from 320 to 1920px`, async ({ page }) => {
      test.slow();
      await page.goto(`/admin${path}`);
      await expect(page.locator("main [aria-busy='true']")).toHaveCount(0, { timeout: 15_000 });
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 800 });
        // Polled: the dashboard's panels stream in, so one reading can catch a half-drawn page.
        await expect.soft.poll(() => pageOverflow(page), { message: `overflow at ${width}px` }).toEqual([]);
        await expect.soft.poll(() => coveredControls(page, "header, main, aside"), { message: `covered at ${width}px` }).toEqual([]);
      }
    });
  }

  test("the phone drawer's theme buttons answer", async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.goto("/admin");
    await page.getByRole("button", { name: "Open navigation" }).click();
    const drawer = page.locator("dialog.admin-drawer");
    for (const [name, cls] of [["Light theme", /\blight\b/], ["Dark theme", /\bdark\b/]] as const) {
      await drawer.getByRole("button", { name }).click();
      await expect(page.locator("html")).toHaveClass(cls);
    }
  });
});

test("the chat field shows one focus ring, on its pill", async ({ page }) => {
  await page.goto("/contact");
  await page.getByRole("button", { name: "Open chat" }).click();
  const field = page.getByPlaceholder("Type a message...");
  await field.focus();
  await expect(field.locator("..")).toHaveCSS("outline-style", "solid");
  // Tailwind's outline-none is a transparent outline, kept for forced colours.
  await expect(field).toHaveCSS("outline-color", "rgba(0, 0, 0, 0)");
});
