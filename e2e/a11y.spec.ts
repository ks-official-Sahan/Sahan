/**
 * Read-only accessibility checks: axe WCAG 2.2 AA scan, console health, keyboard
 * focus, and mobile touch/overflow/nav behaviour. Never mutates data.
 */
import AxeBuilder from "@axe-core/playwright";

import { E2E_POSTS } from "./data";
import { STORAGE_STATE, unlock } from "./helpers";
import { expect, test, type Page } from "./test";

const PUBLIC_ROUTES = [
  "/",
  "/about",
  "/contact",
  "/cv",
  "/works",
  "/updates",
  `/updates/${E2E_POSTS.published.slug}`,
] as const;

const ADMIN_ROUTES = [
  "/admin",
  "/admin/account",
  "/admin/audit",
  "/admin/backups",
  "/admin/blog",
  "/admin/blog/new",
  "/admin/chatbot",
  "/admin/chatbot/conversations",
  "/admin/content",
  "/admin/emails",
  "/admin/leads",
  "/admin/media",
  "/admin/monitoring",
  "/admin/roles",
  "/admin/sessions",
  "/admin/settings",
  "/admin/trash",
  "/admin/users",
  "/admin/webhooks",
  "/admin/works",
  "/admin/works/experience",
  "/admin/works/projects",
  "/admin/works/services",
  "/admin/works/skills",
] as const;

// Mobile checks run only on a subset of admin routes: the shell is shared, so these cover it.
const MOBILE_ADMIN_ROUTES = ["/admin", "/admin/blog", "/admin/users"] as const;

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

test.describe.configure({ mode: "parallel" });

// The login page sits behind the break-glass unlock; every other route loads directly.
async function load(page: Page, path: string): Promise<void> {
  if (path === "/admin/login") await unlock(page);
  else await page.goto(path);
}

// Console errors and uncaught exceptions. Favicon noise is the only exempt message.
function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" && !/favicon/i.test(message.text())) errors.push(message.text());
  });
  page.on("pageerror", (error) => {
    if (!/favicon/i.test(error.message)) errors.push(error.message);
  });
  return errors;
}

// Tab order: each focused element must be visible and show a focus indicator.
async function checkTabOrder(page: Page, presses: number): Promise<string[]> {
  const problems: string[] = [];
  const focused = page.locator(":focus").first();
  for (let i = 1; i <= presses; i++) {
    await page.keyboard.press("Tab");
    if ((await focused.count()) === 0) {
      problems.push(`tab ${i}: no focused element`);
      continue;
    }
    const visible = await focused.isVisible();
    // An outline or box-shadow is the visible focus ring; either one counts.
    const indicator = await focused.evaluate((el) => {
      const style = getComputedStyle(el);
      return (style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0) || style.boxShadow !== "none";
    });
    if (!visible || !indicator) {
      const label = await focused.evaluate((el) => `${el.tagName.toLowerCase()} "${(el.textContent ?? "").trim().slice(0, 30)}"`);
      problems.push(`tab ${i}: ${label} visible=${visible} indicator=${indicator}`);
    }
  }
  return problems;
}

// Pulls the mobile nav open state: the public drawer is always mounted, so check `inert`; the admin shell uses a native dialog.
function mobileNavOpen(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const drawer = document.getElementById("mobile-nav-drawer");
    if (drawer) return !drawer.hasAttribute("inert");
    return [...document.querySelectorAll("dialog")].some((dialog) => dialog.open);
  });
}

function mobileNavButton(page: Page) {
  return page.getByRole("button", { name: "Open navigation" }).filter({ visible: true }).first();
}

/**
 * Ids used more than once. axe 4.x no longer checks this, but a shared id
 * points every <label for> and aria-* reference at the first element only
 * (regression: PasswordField's fixed `f-password` on /admin/account).
 */
function duplicateIds(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const seen = new Map<string, number>();
    for (const el of document.querySelectorAll("[id]")) seen.set(el.id, (seen.get(el.id) ?? 0) + 1);
    return [...seen].filter(([, count]) => count > 1).map(([id, count]) => `${id} x${count}`);
  });
}

/**
 * Document structure axe leaves to best practice: one visible h1, no skipped
 * heading level going down (h2 to h4), no hint inside its control's label,
 * and no positive tabindex, which
 * reorders Tab away from the visual order. Hidden subtrees (Next keeps visited
 * routes mounted but hidden) are ignored.
 */
function structureIssues(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const visible = (el: Element) => el.checkVisibility() || el.matches(".sr-only, .sr-only *");
    const out: string[] = [];
    const headings = [...document.querySelectorAll("h1, h2, h3, h4, h5, h6")].filter(visible);
    const h1s = headings.filter((h) => h.tagName === "H1").length;
    if (h1s !== 1) out.push(`h1 count ${h1s}`);
    let previous = 0;
    for (const heading of headings) {
      const level = Number(heading.tagName[1]);
      if (previous && level > previous + 1) out.push(`h${previous} then h${level} "${(heading.textContent ?? "").trim().slice(0, 30)}"`);
      previous = level;
    }
    // A hint inside the control's own label joins its name (regression: EmailRoutingForm's provider selects).
    for (const control of document.querySelectorAll("input[aria-describedby], select[aria-describedby], textarea[aria-describedby]")) {
      const labels = [...((control as HTMLInputElement).labels ?? [])];
      for (const ref of (control.getAttribute("aria-describedby") ?? "").split(/\s+/)) {
        const hint = ref && document.getElementById(ref);
        if (hint && labels.some((label) => label.contains(hint))) out.push(`#${ref} is inside the label of ${control.getAttribute("name")}`);
      }
    }
    for (const el of document.querySelectorAll("[tabindex]")) {
      if (Number(el.getAttribute("tabindex")) > 0) out.push(`tabindex=${el.getAttribute("tabindex")} on ${el.tagName.toLowerCase()}`);
    }
    return out;
  });
}

test.describe("anonymous", () => {
  // Public routes plus the login page, which needs the unlock first.
  for (const path of [...PUBLIC_ROUTES, "/admin/login"] as const) {
    test(`a11y ${path}`, async ({ page }) => {
      // Full-page load (images, fonts) plus an axe pass; /about alone can take 25 s under parallel load.
      test.slow();
      const errors = collectErrors(page);
      await load(page, path);
      await expect(page.locator("main").first()).toBeVisible();

      const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.length} (${v.nodes[0]?.target.join(" ")})`)).toEqual([]);

      expect(errors).toEqual([]);
      expect(await duplicateIds(page)).toEqual([]);
      expect(await structureIssues(page)).toEqual([]);

      // Skip link is in the public layout only; assert it first so it is the first Tab stop.
      if ((PUBLIC_ROUTES as readonly string[]).includes(path)) {
        await page.keyboard.press("Tab");
        await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
        await page.keyboard.press("Enter");
        await expect(page).toHaveURL(/#main-content$/);
        await expect(page.locator("#main-content")).toBeInViewport();
      }

      expect(await checkTabOrder(page, 3)).toEqual([]);
    });
  }
});

test.describe("admin", () => {
  test.use({ storageState: STORAGE_STATE.owner });

  for (const path of ADMIN_ROUTES) {
    test(`a11y ${path}`, async ({ page }) => {
      const errors = collectErrors(page);
      await page.goto(path);
      await expect(page.locator("main").first()).toBeVisible();

      const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.length} (${v.nodes[0]?.target.join(" ")})`)).toEqual([]);

      expect(errors).toEqual([]);
      expect(await duplicateIds(page)).toEqual([]);
      expect(await structureIssues(page)).toEqual([]);

      expect(await checkTabOrder(page, 3)).toEqual([]);
    });
  }
});

test.describe("mobile", () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

  // Shared mobile assertions for a list of routes; the caller picks the auth state.
  function defineMobileTests(paths: readonly string[]) {
    for (const path of paths) {
      test(`mobile ${path}: no horizontal overflow`, async ({ page }) => {
        await page.goto(path);
        await expect(page.locator("main").first()).toBeVisible();
        // Names what sticks out, so a failure says where to look.
        const wide = await page.evaluate(() => {
          const width = document.documentElement.clientWidth;
          if (document.documentElement.scrollWidth <= width + 1) return [];
          const out: string[] = [];
          for (const el of document.body.querySelectorAll("*")) {
            const rect = el.getBoundingClientRect();
            if (rect.right <= width + 1 || rect.width === 0) continue;
            // Content inside a horizontal scroller is fine; only report what pushes the page.
            let scroller = el.parentElement;
            while (scroller && scroller !== document.body && !/(auto|scroll|hidden|clip)/.test(getComputedStyle(scroller).overflowX)) scroller = scroller.parentElement;
            if (scroller && scroller !== document.body) continue;
            const id = el.id ? `#${el.id}` : "";
            const cls = typeof el.className === "string" ? `.${el.className.trim().split(/\s+/).slice(0, 4).join(".")}` : "";
            out.push(`${el.tagName.toLowerCase()}${id}${cls} right=${Math.round(rect.right)}`);
            if (out.length >= 5) break;
          }
          return out.length ? out : [`scrollWidth ${document.documentElement.scrollWidth} > ${width}`];
        });
        expect(wide).toEqual([]);
      });

      test(`mobile ${path}: touch targets are at least 24x24 or spaced`, async ({ page }) => {
        await page.goto(path);
        await expect(page.locator("main").first()).toBeVisible();
        const offenders = await page.evaluate(() => {
          const MIN = 24;
          const selector = "a[href], button, input:not([type=hidden]), select, textarea, [role=button]";
          const seen = new Set<Element>();
          for (const root of document.querySelectorAll("main, header")) {
            for (const el of root.querySelectorAll(selector)) seen.add(el);
          }
          const targets: { el: Element; rect: DOMRect; small: boolean }[] = [];
          for (const el of seen) {
            // Closed mobile drawer is inert but still laid out off-screen; not a touch target now.
            if (el.closest("[inert]")) continue;
            const style = getComputedStyle(el);
            if (style.display === "none" || style.visibility === "hidden") continue;
            const rect = el.getBoundingClientRect();
            if (rect.width === 0 && rect.height === 0) continue;
            // A 1px sr-only skip link is not a visible touch target until it receives focus.
            if (rect.width <= 1 && rect.height <= 1) continue;
            // WCAG 2.5.8 exempts inline links inside running text.
            if (el.tagName === "A") {
              const host = el.closest("p, li");
              if (host && (host.textContent ?? "").trim().length > (el.textContent ?? "").trim().length) continue;
            }
            targets.push({ el, rect, small: rect.width < MIN || rect.height < MIN });
          }
          // WCAG 2.5.8 spacing exception: an undersized target passes when a 24px circle on
          // its centre touches no other target, and no other undersized target's circle.
          const centre = (r: DOMRect) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
          const out: string[] = [];
          for (const target of targets) {
            if (!target.small) continue;
            const c = centre(target.rect);
            const crowded = targets.some((other) => {
              if (other === target || other.el.contains(target.el) || target.el.contains(other.el)) return false;
              if (other.small) {
                const o = centre(other.rect);
                return Math.hypot(o.x - c.x, o.y - c.y) < MIN;
              }
              const dx = Math.max(other.rect.left - c.x, 0, c.x - other.rect.right);
              const dy = Math.max(other.rect.top - c.y, 0, c.y - other.rect.bottom);
              return Math.hypot(dx, dy) < MIN / 2;
            });
            if (!crowded) continue;
            const text = (target.el.textContent || target.el.getAttribute("aria-label") || target.el.getAttribute("placeholder") || "").trim();
            out.push(`${target.el.tagName.toLowerCase()} "${text.slice(0, 30)}" ${Math.round(target.rect.width)}x${Math.round(target.rect.height)}`);
          }
          return out;
        });
        expect(offenders).toEqual([]);
      });

      test(`mobile ${path}: navigation opens and closes with Escape`, async ({ page }) => {
        await page.goto(path);
        await expect(page.locator("main").first()).toBeVisible();

        const menu = mobileNavButton(page);
        await menu.tap();
        await expect(page.locator("#mobile-nav-drawer:not([inert]), dialog[open]").first()).toBeVisible();
        await expect.poll(() => mobileNavOpen(page)).toBe(true);

        await page.keyboard.press("Escape");
        await expect.poll(() => mobileNavOpen(page)).toBe(false);
        // Focus must return to the trigger so keyboard users keep their place.
        await expect(mobileNavButton(page)).toBeFocused();
      });
    }
  }

  defineMobileTests(PUBLIC_ROUTES);

  test.describe("admin", () => {
    test.use({ storageState: STORAGE_STATE.owner });
    defineMobileTests(MOBILE_ADMIN_ROUTES);
  });
});
