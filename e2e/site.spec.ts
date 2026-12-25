import { expect, test, type Page } from "./test";

// Public chrome and navigation, anonymous. Nav links live in two containers:
// the desktop sidebar block (hidden below md) and the mobile drawer, so every
// lookup filters to visible elements.

const PUBLIC_PAGES = ["/", "/about", "/works", "/contact", "/cv", "/updates"] as const;

const visibleH1 = (page: Page) => page.locator("h1").filter({ visible: true });

test.describe("public pages", () => {
  for (const path of PUBLIC_PAGES) {
    test(`${path} returns 200 with one visible h1 and a title`, async ({ page }) => {
      const response = await page.goto(path);
      expect(response?.status()).toBe(200);
      await expect(visibleH1(page)).toHaveCount(1);
      await expect(page).toHaveTitle(/.+/);
    });
  }

  // A hydration mismatch at the root makes React discard the server HTML and
  // re-render the whole body on the client (React #418/#423/#425), which is
  // invisible in the UI but doubles the page's main-thread cost.
  for (const path of PUBLIC_PAGES) {
    test(`${path} hydrates without a mismatch`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (msg) => msg.type() === "error" && errors.push(msg.text()));
      await page.goto(path, { waitUntil: "load" });
      await page.waitForTimeout(1500);
      expect(errors.filter((e) => /hydrat|#41[89]|#42[35]/i.test(e))).toEqual([]);
    });
  }

  test("home marks Home as the current page in the server HTML", async ({ request }) => {
    const html = await (await request.get("/")).text();
    expect(html).toMatch(/aria-current="page"[^>]*>(?:<[^>]+>)*\s*Home/);
  });
});

test.describe("main navigation", () => {
  // Header links as rendered at desktop width; "Start a project" is the header's Contact CTA.
  const links: Array<[name: string, path: string]> = [
    ["About", "about"],
    ["Works", "works"],
    ["Updates", "updates"],
    ["Start a project", "contact"],
  ];
  for (const [name, path] of links) {
    test(`clicking ${name} navigates to /${path} and shows its h1`, async ({ page }) => {
      await page.goto("/");
      // Scoped to the header: the off-canvas sidebar drawer is also "visible" to Playwright.
      const link = page.locator(".site-header").getByRole("link", { name, exact: true }).filter({ visible: true }).first();
      // The header slides in from CSS (style/globals.css .site-header), so wait for it to settle.
      await expect(link).toBeInViewport();
      await link.click();
      await expect(page).toHaveURL(new RegExp(`/${path}/?$`));
      await expect(visibleH1(page)).toHaveCount(1);
    });
  }
});

// The centred nav pill is absolutely positioned, so nothing stops it sliding
// under the right-hand controls when the header narrows.
for (const width of [768, 900, 1024, 1180, 1280, 1536]) {
  test(`header controls never overlap and keep a contact path at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    const overlaps = await page.locator("header.site-header").evaluate((header) => {
      const boxes = [...header.querySelectorAll<HTMLElement>("a, button, [role=radiogroup]")]
        .filter((el) => el.checkVisibility() && !el.closest("[role=radiogroup] *, [inert]"))
        .map((el) => ({ el, r: el.getBoundingClientRect() }))
        .filter(({ r }) => r.width > 0 && r.height > 0);
      const hits: string[] = [];
      for (const [i, a] of boxes.entries())
        for (const b of boxes.slice(i + 1))
          if (!a.el.contains(b.el) && !b.el.contains(a.el) && a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 1 && b.r.top < a.r.bottom - 1)
            hits.push(`${a.el.textContent?.trim() || a.el.getAttribute("aria-label")} x ${b.el.textContent?.trim() || b.el.getAttribute("aria-label")}`);
      return hits;
    });
    expect(overlaps).toEqual([]);
    await expect(page.locator('header.site-header a[href="/contact"]').filter({ visible: true })).toHaveCount(1);
  });
}

test("unknown url returns 404 with the site not-found page", async ({ page }) => {
  const response = await page.goto("/this-does-not-exist-e2e");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "404" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to homepage" })).toBeVisible();
});

test("FAQ answer grows open, is reachable only while open, and closes again", async ({ page }) => {
  await page.goto("/");
  const trigger = page.locator("#faq-trigger-1");
  const panel = page.locator("#faq-panel-1");
  await trigger.scrollIntoViewIfNeeded();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await expect(panel).toHaveAttribute("inert", "");

  await trigger.click();
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await expect(panel).not.toHaveAttribute("inert", "");
  await expect.poll(async () => (await panel.boundingBox())?.height ?? 0).toBeGreaterThan(20);

  await trigger.click();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await expect.poll(async () => (await panel.boundingBox())?.height ?? 99).toBeLessThan(2);
});

test("header compacts on scroll instead of hiding, and expands back at the top", async ({ page }) => {
  await page.goto("/");
  const header = page.locator("header.site-header");
  await expect(header).toHaveAttribute("data-compact", "false");
  await page.mouse.wheel(0, 800);
  await expect(header).toHaveAttribute("data-compact", "true");
  await expect(header).toBeInViewport();
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(header).toHaveAttribute("data-compact", "false");
});

test("hovering a part of the hero assembly marks its callout, and the callout links to its section", async ({ page }) => {
  await page.goto("/");
  const assembly = page.locator(".assembly");
  // The 3D scene loads after first paint; the callouts are plain links before that.
  await expect(assembly).toHaveAttribute("data-ready", "", { timeout: 20_000 });
  const callout = assembly.getByRole("link", { name: /Interface/ });
  const canvas = (await assembly.locator("canvas").boundingBox())!;
  const row = (await callout.boundingBox())!;
  // The stack sits left of centre in its box; the callout sits level with its part.
  await page.mouse.move(canvas.x + canvas.width * 0.38, row.y + row.height / 2);
  await expect(callout).toHaveAttribute("data-active", "");
  await callout.click();
  await expect(page).toHaveURL(/#works$/);
});

test("marquee pause toggle stops the scrolling copies (WCAG 2.2.2)", async ({ page }) => {
  await page.goto("/");
  // The toggle's parent is the marquee root. Not `:has(> .marquee-toggle)`: that
  // scans every node on the page per poll and cost 3-6s per step.
  const root = page.locator(".marquee-toggle").first().locator("..");
  const toggle = root.getByRole("checkbox", { name: "Pause scrolling" });
  await root.scrollIntoViewIfNeeded();
  await page.mouse.move(0, 0); // hover pauses it too; keep the pointer off the row
  const track = root.locator(".animate-marquee").first();
  await expect(track).toHaveCSS("animation-play-state", "running");
  // Keyboard, not click: a click parks the pointer on the row and hover pauses it too.
  await toggle.press("Space");
  await expect(toggle).toBeChecked();
  await toggle.blur(); // focus inside the row also pauses it (focus-within)
  await expect(track).toHaveCSS("animation-play-state", "paused");
  await toggle.press("Space");
  await expect(toggle).not.toBeChecked();
  await toggle.blur();
  await expect(track).toHaveCSS("animation-play-state", "running");
});

test("theme radios move with arrow keys", async ({ page }) => {
  await page.goto("/");
  // The drawer holds a second (inert, opacity 0) switch; take the header one.
  const group = page.locator("header").getByRole("radiogroup", { name: "Theme" });
  const checked = group.getByRole("radio", { checked: true });
  await expect(checked).toHaveCount(1); // hydrated: next-themes has resolved the theme
  await checked.focus();
  const before = await checked.getAttribute("aria-label");
  await page.keyboard.press("ArrowRight");
  const now = group.getByRole("radio", { checked: true });
  await expect(now).not.toHaveAttribute("aria-label", before ?? "");
  await expect(now).toBeFocused();
});

test("first Tab focuses the skip link and it targets main content", async ({ page }) => {
  await page.goto("/");
  const skip = page.getByRole("link", { name: "Skip to content" });
  await expect(skip).toHaveCount(1);
  await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  await expect(page.locator('a[href="#main-content"]')).toHaveCount(1);
});

test.describe("mobile viewport", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  // Regression: the closed chat panel's wrapper once covered most of the
  // screen and swallowed every tap below the top ~20%.
  test("no hidden overlay blocks taps anywhere on the page", async ({ page }) => {
    await page.goto("/works");
    await expect(visibleH1(page)).toHaveCount(1);
    const blockers = await page.evaluate(() => {
      const hits: string[] = [];
      for (let y = 40; y < innerHeight; y += 80) {
        for (const x of [40, 195, 350]) {
          const el = document.elementFromPoint(x, y);
          if (el?.closest("[id='chat-widget-panel'], [inert]") || el?.matches("div.fixed")) hits.push(`${x},${y}`);
        }
      }
      return hits;
    });
    expect(blockers).toEqual([]);
  });

  test("home renders and the menu button opens the navigation drawer", async ({ page }) => {
    await page.goto("/");
    await expect(visibleH1(page)).toHaveCount(1);

    const opener = page.getByRole("button", { name: "Open navigation" });
    await expect(opener).toBeVisible();
    await opener.click();
    await expect(page.locator('[aria-controls="mobile-nav-drawer"]')).toHaveAttribute("aria-expanded", "true");

    const drawer = page.locator("#mobile-nav-drawer");
    // Push, don't cover: the page slides aside and scales down under the open drawer.
    await expect(page.locator("html")).toHaveAttribute("data-nav-open", "");
    await expect(page.locator(".site-page")).not.toHaveCSS("transform", "none");
    await expect(drawer.getByRole("link", { name: "About", exact: true })).toBeVisible();
    await drawer.getByRole("link", { name: "About", exact: true }).click();
    await expect(page).toHaveURL(/\/about$/);
  });

  test("Escape closes the drawer, restores the page and returns focus to the menu button", async ({ page }) => {
    await page.goto("/");
    const opener = page.getByRole("button", { name: "Open navigation" });
    await opener.click();
    await expect(page.locator("#mobile-nav-drawer")).not.toHaveAttribute("inert", "");
    await page.keyboard.press("Escape");
    await expect(page.locator("#mobile-nav-drawer")).toHaveAttribute("inert", "");
    await expect(page.locator("html")).not.toHaveAttribute("data-nav-open", "");
    await expect(opener).toBeFocused();
  });

  test("drawer keeps its controls on screen, ends on the main action, and a right flick closes it", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Open navigation" }).click();
    const drawer = page.locator("#mobile-nav-drawer");
    await expect(drawer).not.toHaveAttribute("inert", "");
    // Push, don't cover: the page becomes a clipped, rounded card of the viewport it showed.
    await expect(page.locator("html")).toHaveAttribute("data-nav-clip", "");
    await expect(page.locator(".site-page")).toHaveCSS("clip-path", /inset\(/);
    // The rows slide in from the right: measure once they have arrived.
    await expect.poll(() => drawer.evaluate((el) => el.getAnimations({ subtree: true }).filter((a) => a instanceof CSSTransition).length)).toBe(0);
    // Every control sits inside the viewport, the theme switch and close button at the top.
    const viewport = page.viewportSize()!;
    for (const control of [
      drawer.getByRole("radiogroup"),
      drawer.getByRole("button", { name: "Close navigation" }),
      drawer.getByRole("link", { name: /WhatsApp/ }),
      drawer.getByRole("link", { name: "Start a project" }),
    ]) {
      await expect(control).toBeVisible();
      const box = (await control.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    }
    // Peak-end: the last, biggest control is the call to action.
    expect((await drawer.getByRole("link", { name: "Start a project" }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    // Follow then fling: a quick drag right from the page card closes it.
    const y = viewport.height / 2;
    await page.mouse.move(60, y);
    await page.mouse.down();
    for (const dx of [20, 60, 120, 180]) await page.mouse.move(60 + dx, y);
    await page.mouse.up();
    await expect(drawer).toHaveAttribute("inert", "");
    await expect(page.locator("html")).not.toHaveAttribute("data-nav-open", "");
    await expect(page.locator("html")).not.toHaveAttribute("data-nav-dragging", "");
    // The clip comes off once the card has settled back to full size.
    await expect(page.locator("html")).not.toHaveAttribute("data-nav-clip", "");
  });

  test("a short slow drag springs back open, and a tap on the page card closes it", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Open navigation" }).click();
    const drawer = page.locator("#mobile-nav-drawer");
    await expect(drawer).not.toHaveAttribute("inert", "");
    const y = page.viewportSize()!.height / 2;
    await page.mouse.move(60, y);
    await page.mouse.down();
    await page.mouse.move(80, y, { steps: 4 });
    await page.waitForTimeout(400); // slow: well under the flick velocity
    await page.mouse.move(90, y);
    await page.mouse.up();
    // Letting go is not a tap: it stays open.
    await expect(drawer).not.toHaveAttribute("inert", "");
    await expect(page.locator("html")).toHaveAttribute("data-nav-open", "");
    await page.mouse.click(60, y);
    await expect(drawer).toHaveAttribute("inert", "");
  });
});

test("Lake View Villa project page shows its live coastal scene; other projects do not", async ({ page }) => {
  await page.goto("/works/lakeview-villa-tangalle");
  const figure = page.locator("figure", { has: page.locator(".coast-scene canvas") });
  await expect(figure).toBeVisible();
  await expect(figure.locator("figcaption")).toContainText("Tangalle");
  // Decorative: hidden from assistive tech, explained by the caption.
  await expect(figure.locator(".coast-scene")).toHaveAttribute("aria-hidden", "true");
  const box = (await figure.locator("canvas").boundingBox())!;
  expect(box.width).toBeGreaterThan(200);
  expect(box.height).toBeGreaterThan(100);

  await page.goto("/works");
  const other = await page.locator('main a[href^="/works/"]:not([href="/works/lakeview-villa-tangalle"])').first().getAttribute("href");
  await page.goto(other!);
  await expect(page.locator(".coast-scene")).toHaveCount(0);
});

test("project page: links are real buttons, facts sit beside the story, next project is one click away", async ({ page }) => {
  await page.goto("/works/questside");
  await expect(page).toHaveTitle("QuestSide Real Estate website developer | Sahan Sachintha");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("QuestSide Real Estate website");
  await expect(page.getByText(/Sahan Sachintha built the QuestSide Real Estate website in 2024/)).toBeVisible();
  const links = page.getByRole("list", { name: "Links" });
  const main = links.getByRole("link", { name: /Website.*opens in a new tab/ });
  await expect(main).toHaveAttribute("href", "https://questside.ae");
  await expect(main).toHaveClass(/btn-primary/);
  // The Vercel deployment is always offered as a secondary mirror.
  const mirror = links.getByRole("link", { name: /Mirror/ });
  await expect(mirror).toHaveAttribute("href", "https://questside-ae.vercel.app");
  await expect(mirror).toHaveClass(/btn-quiet/);
  const box = (await main.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);

  const facts = page.getByRole("complementary", { name: "Project facts" });
  await expect(facts.getByText("Role", { exact: true })).toBeVisible();
  await expect(facts.getByText("Year", { exact: true })).toBeVisible();

  const next = page.getByRole("link", { name: /^Next:/ });
  const href = (await next.getAttribute("href"))!;
  expect(href).toMatch(/^\/works\/[a-z0-9-]+$/);
  expect(href).not.toBe("/works/questside");
  await next.click();
  await expect(page).toHaveURL(new RegExp(`${href}$`));
});

test("project page shows extra screens when a project has them, and none otherwise", async ({ page }) => {
  await page.goto("/works/hatchy");
  const gallery = page.getByRole("region", { name: "Screens" });
  await expect(gallery).toBeVisible();
  const shots = gallery.getByRole("img");
  await expect(shots).toHaveCount(7);
  for (const alt of await shots.evaluateAll((images) => images.map((image) => image.getAttribute("alt")))) {
    expect(alt?.length ?? 0).toBeGreaterThan(10);
  }
  await page.goto("/works/questside");
  await expect(page.getByRole("region", { name: "Screens" })).toHaveCount(0);
  // questside.ae sends frame-ancestors 'none', so it never gets an empty live-preview frame.
  await expect(page.getByRole("region", { name: "Live preview" })).toHaveCount(0);
});

test("works list follows the curated order and lists the new projects", async ({ page }) => {
  await page.goto("/works");
  const hrefs = await page.locator('main a[href^="/works/"]').evaluateAll((anchors) => [
    ...new Set(anchors.map((anchor) => anchor.getAttribute("href"))),
  ]);
  expect(hrefs.slice(0, 4)).toEqual(["/works/wizzie-words", "/works/reaktu", "/works/hatchy", "/works/lakeview-villa-tangalle"]);
  for (const slug of ["encyclos", "carp-intelligence", "valorem-property-finder", "green-roamer", "evision-it", "ppa-rcc"]) {
    expect(hrefs).toContain(`/works/${slug}`);
  }
  await page.goto("/works/green-roamer");
  await expect(page.getByRole("list", { name: "Links" }).getByRole("link", { name: /YouTube channel/ })).toHaveAttribute(
    "href",
    "https://www.youtube.com/@GreenRoamer"
  );
});

// The works tabs are server-rendered on the "all" tab and pick up ?wt= after
// hydration, so a shared link still opens on its tab.
test.describe("works tabs", () => {
  test("a ?wt= link opens on its tab and a click updates the URL", async ({ page }) => {
    await page.goto("/works?wt=pro");
    await expect(page.locator("#works-tab-products")).toHaveAttribute("aria-selected", "true");
    await page.locator("#works-tab-client").click();
    await expect(page.locator("#works-tab-client")).toHaveAttribute("aria-selected", "true");
    await expect(page).toHaveURL(/[?&]wt=des\b/);
  });

  test("/works server HTML carries the project list", async ({ request }) => {
    const html = await (await request.get("/works")).text();
    expect(html).toContain('id="works-tab-all"');
    expect(html).toMatch(/id="works-tab-all"[^>]*aria-selected="true"|aria-selected="true"[^>]*id="works-tab-all"/);
  });
});

test.describe("photos on Cloudinary", () => {
  test("every photo of a project page arrives, and none comes from this site", async ({ page }) => {
    await page.goto("/works/questside");
    const photos = page.locator("main img");
    await expect(photos.first()).toBeVisible();
    for (const photo of await photos.all()) {
      await photo.scrollIntoViewIfNeeded();
      await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
      expect(await photo.evaluate((img: HTMLImageElement) => img.currentSrc)).toContain("https://res.cloudinary.com/");
    }
  });

  test("the old addresses still lead to the files, and project pages are not caught", async ({ request }) => {
    for (const [path, target] of [
      ["/works/questside.webp", /\/image\/upload\/f_auto,q_auto,w_1920,c_limit\/v1\/site\/works\/questside$/],
      ["/me/sahan-card.jpg", /\/v1\/site\/me\/sahan-card$/],
      ["/aud/cts.mp3", /\/video\/upload\/v1\/site\/aud\/cts\.mp3$/],
    ] as const) {
      const response = await request.get(path, { maxRedirects: 0 });
      expect(response.status()).toBe(307);
      expect(response.headers().location).toMatch(target);
    }
    for (const path of ["/works/questside", "/me/icon.svg"]) expect((await request.get(path, { maxRedirects: 0 })).status()).toBe(200);
  });

  test("the page policy lets the music play", async ({ page }) => {
    await page.goto("/");
    const result = await page.evaluate(
      () =>
        new Promise<string>((resolve) => {
          document.addEventListener("securitypolicyviolation", (event) => resolve(`blocked: ${event.blockedURI}`));
          const audio = new Audio("/aud/cts.mp3");
          audio.preload = "metadata";
          audio.onloadedmetadata = () => resolve("loaded");
          audio.onerror = () => resolve(`error: ${audio.error?.message}`);
        }),
    );
    expect(result).toBe("loaded");
  });
});
