/**
 * Read-only accessibility checks: axe WCAG 2.2 AA scan, console health, keyboard
 * focus, and mobile touch/overflow/nav behaviour. Never mutates data.
 */
import { CMS_PAGES } from "../lib/cms/registry";
import AxeBuilder from "@axe-core/playwright";

import { createToken } from "../packages/auth-kit/src/invite-token";
import { E2E_POSTS, E2E_ROWS, E2E_USERS } from "./data";
import { STORAGE_STATE, openUserSheet, unlock } from "./helpers";
import { expect, test, type Page } from "./test";

const PUBLIC_ROUTES = [
  "/",
  "/about",
  "/contact",
  "/cv",
  "/feedback",
  "/privacy",
  "/privacy/request",
  "/cookies",
  "/terms",
  "/refunds",
  "/works",
  "/updates",
  `/updates/${E2E_POSTS.published.slug}`,
] as const;

const ADMIN_ROUTES = [
  "/admin",
  "/admin/account",
  "/admin/ai",
  "/admin/ai/activity",
  "/admin/ai/providers/voyage",
  "/admin/ai/activity?period=90&view=model",
  "/admin/ai/blog",
  "/admin/ai/topics",
  "/admin/ai/providers",
  "/admin/ai/chains",
  "/admin/ai/history",
  "/admin/ai/providers/anthropic",
  "/admin/audit",
  "/admin/backups",
  "/admin/blog",
  "/admin/blog/new",
  "/admin/chatbot",
  "/admin/feedback",
  "/admin/feedback/invites",
  "/admin/chatbot/conversations",
  "/admin/chatbot/knowledge",
  "/admin/chatbot/settings",
  "/admin/chatbot/playground",
  "/admin/content",
  "/admin/emails",
  "/admin/leads",
  "/admin/media/accounts",
  "/admin/media/chain",
  "/admin/media/moves",
  "/admin/media",
  "/admin/media/library",
  "/admin/monitoring",
  "/admin/roles",
  "/admin/sessions",
  "/admin/settings",
  "/admin/trash",
  "/admin/users",
  "/admin/webhooks",
  "/admin/api-clients",
  "/admin/works",
  "/admin/works/experience",
  "/admin/works/projects",
  "/admin/works/services",
  "/admin/works/skills",
  "/admin/works/experience/new",
  "/admin/works/projects/new",
  "/admin/works/services/create",
  "/admin/works/skills/create",
  `/admin/emails/${E2E_ROWS.email.id}`,
  `/admin/leads/${E2E_ROWS.lead.id}`,
  `/admin/chatbot/conversations/${E2E_ROWS.conversation.sessionId}`,
  `/admin/media/${E2E_ROWS.media.id}`,
  `/admin/media/moves/${E2E_ROWS.mediaMove.id}`,
  `/admin/monitoring/${E2E_ROWS.product.id}`,
] as const;

// Pages only the developer role renders (SUPER_ADMIN may never hold these permissions),
// and pages whose sections differ for it: settings shows cache, cron, security and IP allowlist.
const DEVELOPER_ROUTES = [
  "/admin/chatbot",
  "/admin/chatbot/training",
  "/admin/chatbot/training/new",
  `/admin/chatbot/training/${E2E_ROWS.training.id}`,
  "/admin/chatbot/improvements",
  "/admin/chatbot/improvements/new",
  `/admin/chatbot/improvements/${E2E_ROWS.draft.id}`,
  "/admin/settings",
] as const;

// Detail pages reached from their list: the first row link, which must exist.
const LINKED_DETAILS = [
  { list: "/admin/blog", href: /^\/admin\/blog\/(?!new$)[^/?#]+$/ },
  { list: "/admin/content", href: /^\/admin\/content\/[^/?#]+$/ },
  { list: "/admin/works/experience", href: /^\/admin\/works\/experience\/(?!new$)[^/?#]+$/ },
  { list: "/admin/works/projects", href: /^\/admin\/works\/projects\/(?!new$)[^/?#]+$/ },
  { list: "/admin/works/services", href: /^\/admin\/works\/services\/(?!create$)[^/?#]+$/ },
  { list: "/admin/works/skills", href: /^\/admin\/works\/skills\/(?!create$)[^/?#]+$/ },
] as const;

// The navigation drawer is shell, shared by every admin page: three routes cover it.
// Overflow and touch targets come from page content, so those run on every route.
const MOBILE_ADMIN_NAV_ROUTES = ["/admin", "/admin/blog", "/admin/users"] as const;

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

// Tab stops checked per page: past the header into the page's own controls.
const TAB_WALK = 12;
/** Tab stops walked inside main after the shell walk, so page content is reached, not only the nav. */
const MAIN_WALK = 30;

test.describe.configure({ mode: "parallel" });

// The login page sits behind the break-glass unlock; every other route loads directly.
async function load(page: Page, path: string): Promise<void> {
  if (path === "/admin/login") await unlock(page);
  else await page.goto(path);
}

// Console errors and uncaught exceptions. Exempt: favicon noise, and what Cloudflare Turnstile's
// own script logs on pages with its widget.
function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" && !/favicon/i.test(message.text()) && !message.location().url.startsWith("https://challenges.cloudflare.com/")) errors.push(message.text());
  });
  page.on("pageerror", (error) => {
    if (!/favicon/i.test(error.message)) errors.push(error.message);
  });
  return errors;
}

// Tab order: each focused element must be visible and show a focus indicator.
// `within` scopes the walk to one region: it starts at the region and stops once focus leaves it.
async function checkTabOrder(page: Page, presses: number, within?: string): Promise<string[]> {
  const problems: string[] = [];
  const tag = within ? `${within} tab` : "tab";
  if (within) {
    // Start the sequential-focus point at the region itself, then Tab into its content.
    await page.locator(within).first().evaluate((el) => {
      if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
      (el as HTMLElement).focus({ preventScroll: true });
    });
  }
  for (let i = 1; i <= presses; i++) {
    await page.keyboard.press("Tab");
    // One round trip per stop: long admin forms otherwise spend the test timeout on the walk.
    const stop = await page.evaluate((scope) => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      if (scope && !el.closest(scope)) return "left";
      // Cloudflare Turnstile: its own iframe draws the focus ring; the host div cannot show one.
      if (el.closest("[data-turnstile]")) return { indicator: true, visible: true, label: "turnstile" };
      const style = getComputedStyle(el);
      // An outline or box-shadow is the visible focus ring; either one counts.
      const indicator = (style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0) || style.boxShadow !== "none";
      const visible = el.checkVisibility({ visibilityProperty: true }) && el.getBoundingClientRect().width > 0;
      const type = el instanceof HTMLInputElement ? `[type=${el.type}]` : "";
      const label = `${el.tagName.toLowerCase()}${type}#${el.id}.${String(el.className).split(" ").slice(0, 4).join(".")} "${(el.textContent ?? "").trim().slice(0, 30)}"`;
      return { indicator, visible, label };
    }, within ?? null);
    if (stop === null) {
      // Past the last control Tab leaves the page: the end of the walk on a short page.
      if (i === 1 && !within) problems.push("tab 1: no focused element");
      break;
    }
    if (stop === "left") break;
    if (!stop.visible || !stop.indicator) problems.push(`${tag} ${i}: ${stop.label} visible=${stop.visible} indicator=${stop.indicator}`);
  }
  return problems;
}

/**
 * Waits until the page is the one it will be at rest: the window has focus (headed runs lose
 * :focus-visible otherwise), streamed content replaced its skeleton, fonts are in, and entrance
 * animations are finished.
 */
async function settle(page: Page): Promise<void> {
  await page.bringToFront();
  await expect(page.locator("main [aria-busy='true']")).toHaveCount(0, { timeout: 15_000 });
  // Not every skeleton is aria-busy (the dashboard's cards): React's boundary markers say what is still to come.
  await expect(page.locator('template[id^="B:"]')).toHaveCount(0, { timeout: 15_000 });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  // Contrast is judged at rest: end entrance fades, and drop scroll-driven reveals (whose
  // progress depends on where the page happens to be scrolled) back to their visible default.
  // Polled: a fade that starts after a streamed chunk lands is caught on the next pass.
  await expect
    .poll(() =>
      page.evaluate(() => {
        const running = document.getAnimations().filter((a) => a.playState === "running");
        for (const animation of running) {
          // Scroll-driven: finish() does not last, a later layout change puts it back mid-fade.
          if (animation.timeline !== document.timeline) {
            animation.cancel();
            continue;
          }
          try {
            animation.finish();
          } catch {
            animation.cancel(); // infinite: finish() throws
          }
        }
        // Motion's staggered admin reveals start after a delay, so a fade may not exist yet as an
        // animation; its inline opacity says it has not reached rest.
        const fading = [...document.querySelectorAll<HTMLElement>("[data-reveal][style*='opacity']")].filter((el) => el.style.opacity !== "" && Number(el.style.opacity) < 1).length;
        return fading + document.getAnimations().filter((a) => a.playState === "running" && a.effect?.getTiming().iterations !== Infinity).length;
      }),
    )
    .toBe(0);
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

/** One line per axe violation; contrast failures carry the colours and ratio, so the fix is obvious. */
function describe(v: { id: string; nodes: { target: unknown[]; any: { data?: unknown }[] }[] }): string {
  const node = v.nodes[0];
  const data = node?.any[0]?.data as { fgColor?: string; bgColor?: string; contrastRatio?: number } | undefined;
  const colours = data?.fgColor ? ` ${data.fgColor} on ${data.bgColor} = ${data.contrastRatio}` : "";
  return `${v.id}: ${v.nodes.length} (${node?.target.join(" ")})${colours}`;
}

/**
 * The checks every page gets: axe WCAG 2.2 AA, console, duplicate ids, structure, then two Tab
 * walks: the shell (header, sidebar) from the top of the page, and the page's own content in main.
 * `presses` 0 skips both walks.
 */
async function audit(page: Page, errors: string[], presses = TAB_WALK): Promise<void> {
  await settle(page);
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(results.violations.map(describe)).toEqual([]);
  expect(errors).toEqual([]);
  expect(await duplicateIds(page)).toEqual([]);
  expect(await structureIssues(page)).toEqual([]);
  if (presses === 0) return;
  expect(await checkTabOrder(page, presses)).toEqual([]);
  expect(await checkTabOrder(page, MAIN_WALK, "main")).toEqual([]);
}

/** First link on `list` whose path matches `href`; fails when the list has none. */
async function firstLink(page: Page, list: string, href: RegExp): Promise<string> {
  await page.goto(list);
  await expect(page.locator("main").first()).toBeVisible();
  // Polled: lists stream in after the shell, so the first read can see only the skeleton.
  let found: string | undefined;
  await expect
    .poll(
      async () => {
        const paths = await page.locator("main a[href]").evaluateAll((links) => links.map((a) => new URL((a as HTMLAnchorElement).href).pathname));
        found = paths.find((path) => href.test(path));
        return found;
      },
      { message: `no link matching ${href} on ${list}`, timeout: 15_000 },
    )
    .toBeTruthy();
  return found as string;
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
    // Visual hierarchy: a heading is never set larger than its outline parent (the
    // nearest earlier heading of a lower level) when both sit in the same section.
    // Unrelated sections (a sidebar, a closing call to action) are not compared.
    // sr-only headings have no visual size.
    const sized = headings.filter((h) => !h.matches(".sr-only, .sr-only *"));
    const size = (el: Element) => parseFloat(getComputedStyle(el).fontSize);
    const box = (el: Element) => el.parentElement?.closest("section, article, aside, footer, header, nav, form, dialog, [role=dialog], main");
    const text = (el: Element) => `${el.tagName.toLowerCase()} "${(el.textContent ?? "").trim().slice(0, 30)}"`;
    sized.forEach((child, index) => {
      const level = Number(child.tagName[1]);
      const parent = sized.slice(0, index).reverse().find((h) => Number(h.tagName[1]) < level);
      if (parent && box(parent)?.contains(child) && size(child) > size(parent)) {
        out.push(`${text(child)} ${size(child)}px > its parent ${text(parent)} ${size(parent)}px`);
      }
    });
    const h1 = sized.find((h) => h.tagName === "H1");
    if (h1 && size(h1) <= parseFloat(getComputedStyle(document.body).fontSize)) out.push(`h1 ${size(h1)}px is not larger than body text`);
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

      // Skip link is in the public layout only; assert it first so it is the first Tab stop.
      if ((PUBLIC_ROUTES as readonly string[]).includes(path)) {
        await page.keyboard.press("Tab");
        await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
        await page.keyboard.press("Enter");
        await expect(page).toHaveURL(/#main-content$/);
        await expect(page.locator("#main-content")).toBeInViewport();
      }

      await audit(page, errors);
    });
  }

  test("a11y /works/[slug]", async ({ page }) => {
    test.slow();
    const path = await firstLink(page, "/works", /^\/works\/[^/?#]+$/);
    const errors = collectErrors(page);
    await page.goto(path);
    await expect(page.locator("main").first()).toBeVisible();
    await audit(page, errors);
  });

  // One unlock for all three: the server allows only a few per IP per 10 minutes.
  test("a11y anonymous auth screens", async ({ page }) => {
    test.slow();
    const secret = process.env.AUTH_SECRET;
    if (!secret) throw new Error("Set AUTH_SECRET for the token screens");
    await unlock(page);
    // A well-formed token with no database row renders the "no longer valid" screen.
    const token = encodeURIComponent(createToken(secret).token);
    for (const path of ["/admin/forgot-password", `/admin/set-password?token=${token}`, `/admin/confirm-email?token=${token}`]) {
      await test.step(path.split("?")[0], async () => {
        const errors = collectErrors(page);
        await page.goto(path);
        await expect(page.locator("main").first()).toBeVisible();
        await audit(page, errors);
      });
    }
  });
});

test.describe("admin", () => {
  test.use({ storageState: STORAGE_STATE.owner });

  for (const path of ADMIN_ROUTES) {
    test(`a11y ${path}`, async ({ page }) => {
      const errors = collectErrors(page);
      await page.goto(path);
      await expect(page.locator("main").first()).toBeVisible();
      await audit(page, errors);
    });
  }

  for (const { list, href } of LINKED_DETAILS) {
    test(`a11y ${list}/[detail]`, async ({ page }) => {
      const path = await firstLink(page, list, href);
      const errors = collectErrors(page);
      await page.goto(path);
      await expect(page.locator("main").first()).toBeVisible();
      await audit(page, errors);
    });
  }

  // Every content page, not only the first: each has its own section editors.
  // One test per page (from the registry the panel renders) so they run in parallel.
  for (const slug of CMS_PAGES) {
    test(`a11y /admin/content/${slug}`, async ({ page }) => {
      const errors = collectErrors(page);
      await page.goto(`/admin/content/${slug}`);
      await expect(page.locator("main").first()).toBeVisible();
      await audit(page, errors, 0);
    });
  }

  // Overlays: what the page hides until opened is scanned too.
  test("a11y open manage-user sheet", async ({ page }) => {
    const errors = collectErrors(page);
    const dialog = await openUserSheet(page, E2E_USERS.editor.email);
    const results = await new AxeBuilder({ page }).include("dialog[open], [role=dialog]").withTags(WCAG_TAGS).analyze();
    expect(results.violations.map(describe)).toEqual([]);
    expect(errors).toEqual([]);
    expect(await duplicateIds(page)).toEqual([]);
    await expect(dialog).toBeVisible();
  });

  test("a11y /admin/account with every disclosure open", async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto("/admin/account");
    await expect(page.locator("main").first()).toBeVisible();
    // The security section streams in after the shell: wait for its disclosures.
    await expect(page.locator("main details summary", { hasText: "Remove the app" })).toBeVisible();
    await page.locator("main details").evaluateAll((all) => all.forEach((d) => ((d as HTMLDetailsElement).open = true)));
    await audit(page, errors, 0);
  });
});

test.describe("developer", () => {
  test.use({ storageState: STORAGE_STATE.developer });

  for (const path of DEVELOPER_ROUTES) {
    test(`a11y developer ${path}`, async ({ page }) => {
      const errors = collectErrors(page);
      await page.goto(path);
      await expect(page.locator("main").first()).toBeVisible();
      await audit(page, errors);
    });
  }
});

// The public site defaults to light and the admin to dark (each ThemeProvider's
// defaultTheme), so the sweeps above check one theme per surface. This block
// checks the other one: dark for the public routes, light for the admin.
// next-themes reads localStorage "theme" before paint.
test.describe("other theme", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("theme", "light"));
  });

  for (const path of PUBLIC_ROUTES) {
    test(`a11y dark ${path}`, async ({ page }) => {
      test.slow();
      const errors = collectErrors(page);
      // Runs after the beforeEach script, so dark wins for the public routes.
      await page.addInitScript(() => localStorage.setItem("theme", "dark"));
      await page.goto(path);
      await expect(page.locator("html")).toHaveClass(/\bdark\b/);
      await audit(page, errors, 0);
    });
  }

  test.describe("admin", () => {
    test.use({ storageState: STORAGE_STATE.owner });
    for (const path of ADMIN_ROUTES) {
      test(`a11y light ${path}`, async ({ page }) => {
        const errors = collectErrors(page);
        await page.goto(path);
        await expect(page.locator("html")).toHaveClass(/\blight\b/);
        await expect(page.locator("main").first()).toBeVisible();
        await audit(page, errors, 0);
      });
    }
  });
});

test.describe("mobile", () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

  // Shared mobile assertions for a list of routes; the caller picks the auth state.
  function defineMobileTests(paths: readonly string[], navPaths: readonly string[] = paths) {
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
            // A fixed element stretches to the already-widened viewport: a symptom, not a cause.
            if (getComputedStyle(el).position === "fixed") continue;
            // Content inside a horizontal scroller is fine, unless the scroller itself sticks out;
            // only report what pushes the page.
            let scroller = el.parentElement;
            while (scroller && scroller !== document.body && !/(auto|scroll|hidden|clip)/.test(getComputedStyle(scroller).overflowX)) scroller = scroller.parentElement;
            if (scroller && scroller !== document.body && scroller.getBoundingClientRect().right <= width + 1) continue;
            const id = el.id ? `#${el.id}` : "";
            const cls = typeof el.className === "string" ? `.${el.className.trim().split(/\s+/).slice(0, 4).join(".")}` : "";
            out.push(`${el.tagName.toLowerCase()}${id}${cls} right=${Math.round(rect.right)}`);
            if (out.length >= 5) break;
          }
          if (out.length) return out;
          // Nothing in flow sticks out: an absolute element escaping its scroller's clip
          // (its containing block is outside the scroller) is the usual cause.
          const escaped = [...document.body.querySelectorAll("*")]
            .filter((el) => el.getBoundingClientRect().right > width + 1 && getComputedStyle(el).position === "absolute")
            .slice(0, 3)
            .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).trim().split(/\s+/).slice(0, 3).join(".")} absolute right=${Math.round(el.getBoundingClientRect().right)}`);
          return [`scrollWidth ${document.documentElement.scrollWidth} > ${width}`, ...escaped];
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
            // The content of a closed <details> still has a size, but cannot be touched.
            if (!el.checkVisibility()) continue;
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
          // A pinned bar (the top bar, a form's Save bar on phones) floats over the content that
          // scrolls under it. A target beneath it is covered, not crowded: it is reached by
          // scrolling it into the open. So only targets in the same layer are compared.
          const layer = (el: Element): Element | null => {
            for (let node: Element | null = el; node && node !== document.body; node = node.parentElement) {
              const position = getComputedStyle(node).position;
              if (position === "sticky" || position === "fixed") return node;
            }
            return null;
          };
          const out: string[] = [];
          for (const target of targets) {
            if (!target.small) continue;
            const c = centre(target.rect);
            const crowded = targets.some((other) => {
              if (other === target || other.el.contains(target.el) || target.el.contains(other.el)) return false;
              if (layer(other.el) !== layer(target.el)) return false;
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

      if (navPaths.includes(path)) test(`mobile ${path}: navigation opens and closes with Escape`, async ({ page }) => {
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
    defineMobileTests(ADMIN_ROUTES, MOBILE_ADMIN_NAV_ROUTES);
  });
});
