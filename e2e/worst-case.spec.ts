/**
 * Every public and admin page with the data real people type: long names, one-letter names, emoji,
 * missing photos, counts of one, empty lists and very long ones (e2e/worst-case.ts).
 *   pnpm e2e:worst          compile, serve each dataset, run this file
 *   E2E_SUITE=worst-case E2E_DATASETS=worst,one E2E_BASE_URL=http://localhost:3200 pnpm exec playwright test
 *                           against a `scripts/break-ui.mts` that is already running
 * The launcher signs the owner in for each dataset. Read-only: no test saves anything.
 */
import { layoutProblems, textProblems } from "./layout";
import { expect, test, type Page } from "./test";

const DATASETS = (process.env.E2E_DATASETS ?? "worst,one,empty,huge").split(",");
/** Smallest phone, large phone, tablet, laptop, desktop. */
const WIDTHS = [320, 640, 768, 1024, 1280] as const;

const PUBLIC = ["/", "/about", "/contact", "/cv", "/feedback", "/privacy", "/privacy/request", "/cookies", "/terms", "/refunds", "/works", "/updates"];
const ADMIN = [
  "/admin", "/admin/account", "/admin/ai", "/admin/ai/activity", "/admin/ai/blog", "/admin/ai/chains", "/admin/ai/history", "/admin/ai/providers", "/admin/ai/topics",
  "/admin/api-clients", "/admin/audit", "/admin/backups", "/admin/blog", "/admin/blog/new", "/admin/chatbot", "/admin/chatbot/conversations", "/admin/chatbot/improvements",
  "/admin/chatbot/improvements/new", "/admin/chatbot/knowledge", "/admin/chatbot/playground", "/admin/chatbot/settings", "/admin/chatbot/training", "/admin/chatbot/training/new",
  "/admin/content", "/admin/content/home", "/admin/content/about", "/admin/emails", "/admin/feedback", "/admin/leads", "/admin/media", "/admin/media/accounts", "/admin/media/chain",
  "/admin/media/library", "/admin/media/moves", "/admin/monitoring", "/admin/roles", "/admin/sessions", "/admin/settings", "/admin/trash", "/admin/users", "/admin/webhooks", "/admin/works",
  "/admin/works/experience", "/admin/works/experience/new", "/admin/works/projects", "/admin/works/projects/new", "/admin/works/services", "/admin/works/services/create",
  "/admin/works/skills", "/admin/works/skills/create",
];
/** Lists whose first rows are opened too. */
const DETAILS = [
  "/updates", "/works", "/admin/api-clients", "/admin/blog", "/admin/chatbot/conversations", "/admin/chatbot/improvements", "/admin/chatbot/training", "/admin/emails", "/admin/feedback",
  "/admin/leads", "/admin/media/library", "/admin/monitoring", "/admin/works/experience", "/admin/works/projects", "/admin/works/services", "/admin/works/skills",
];
/** Lists that page or cap their rows, so 1,284 of them must not reach the browser. */
const PAGED = ["/admin/audit", "/admin/blog", "/admin/chatbot/conversations", "/admin/emails", "/admin/feedback", "/admin/leads", "/admin/media/library", "/admin/sessions", "/admin/users", "/updates", "/feedback"];

/** Opens a page and returns what the browser reported wrong with it. */
async function visit(page: Page, route: string): Promise<string[]> {
  const errors: string[] = [];
  // React reports a server and browser mismatch here (error 418).
  page.on("pageerror", (error) => errors.push(`page error: ${error.message.slice(0, 200)}`));
  const response = await page.goto(route);
  expect(response?.status(), route).toBe(200);
  await expect(page.locator("h1").first()).toBeAttached();
  await expect(page.getByRole("heading", { name: "Page not found" })).toHaveCount(0);
  return errors;
}

/** Everything wrong with the open page at every width. */
async function problems(page: Page): Promise<string[]> {
  const found = textProblems(await page.locator("body").innerText());
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    // Two frames: resize observers have run and their layout is in place.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    found.push(...(await layoutProblems(page)).map((problem) => `${width}px: ${problem}`));
  }
  return found;
}

test.describe("the checks themselves", () => {
  const CASES: [string, string, RegExp][] = [
    ["a page wider than the screen", `<div style="width:900px">wide</div>`, /page is 9\d\dpx wide/],
    ["a control pushed out of a clipped row", `<div style="overflow:hidden;width:200px;display:flex"><span style="flex:0 0 300px">name</span><button>Menu</button></div>`, /cannot be reached: button.*Menu/],
    ["a squashed avatar", `<span class="size-9 rounded-full" style="display:block;width:20px;height:36px">J</span>`, /squashed to 20x36/],
    ["a photo that did not load", `<img alt="" src="data:image/png;base64,AAAA" width="40" height="40">`, /broken image/],
    ["a list with nothing in it", `<main><h2>Services</h2><ul class="card"></ul></main>`, /empty list: ul/],
  ];
  for (const [name, html, expected] of CASES) {
    test(`find ${name}`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 600 });
      await page.setContent(html);
      await expect.poll(async () => (await layoutProblems(page)).join("\n")).toMatch(expected);
    });
  }

  test("accept a link whose long name is cut with an ellipsis", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 600 });
    await page.setContent(`<div style="overflow:hidden;white-space:nowrap;text-overflow:ellipsis;width:120px"><a href="#">Northwind Industries Holdings customer onboarding</a></div>`);
    expect(await layoutProblems(page)).toEqual([]);
  });

  test("accept a control inside a list that scrolls sideways", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 600 });
    await page.setContent(`<div style="overflow-x:auto;width:200px;display:flex"><span style="flex:0 0 300px">name</span><button>Menu</button></div>`);
    expect(await layoutProblems(page)).toEqual([]);
  });

  test("find text no reader should see, and nothing else", () => {
    expect(textProblems("1 inquiries, 5 skill(s), NaN ms, $12345.67, \uD83E Fox")).toHaveLength(5);
    expect(textProblems("1 inquiry, 21 users, 2.1 hours, $12,345.67, 🦊 Fox, 1 of 3 users")).toEqual([]);
  });
});

for (const dataset of DATASETS) {
  test.describe(`${dataset} data`, () => {
    // Another country's browser: dates and numbers written with its own format would not match the server's.
    test.use({ extraHTTPHeaders: { "x-break-data": dataset }, locale: "de-DE", timezoneId: "Asia/Tokyo", contextOptions: { reducedMotion: "reduce" } });

    test.beforeEach(async ({ page, baseURL }) => {
      // No outside service is part of this test.
      await page.route((url) => url.origin !== new URL(baseURL!).origin && url.protocol.startsWith("http"), (route) => route.abort());
    });

    if (dataset === "huge") {
      for (const route of PAGED) {
        test(`${route} stays light`, async ({ page }) => {
          expect(await visit(page, route)).toEqual([]);
          expect(await page.locator("*").count()).toBeLessThan(6_000);
        });
      }
      return;
    }

    for (const route of [...PUBLIC, ...ADMIN]) {
      test(`${route} holds`, async ({ page }) => {
        const errors = await visit(page, route);
        expect([...errors, ...(await problems(page))]).toEqual([]);
      });
    }

    if (dataset === "empty") {
      const EMPTY: [string, string[]][] = [
        ["/", ["No projects published yet.", "No services listed yet.", "No tools listed yet."]],
        ["/about", ["No services listed yet.", "No skills listed yet.", "No roles listed yet."]],
        ["/works", ["No projects published yet."]],
        ["/updates", ["No updates published yet."]],
        ["/feedback", ["No feedback published yet."]],
      ];
      for (const [route, titles] of EMPTY) {
        test(`${route} says what is missing and offers a next step`, async ({ page }) => {
          await visit(page, route);
          for (const title of titles) await expect(page.getByText(title, { exact: true })).toBeVisible();
          for (const empty of await page.locator("[data-empty]").all()) await expect(empty.getByRole("link")).toHaveCount(1);
          // Counting to zero is not proof, and there is nothing to filter.
          await expect(page.getByText(/Projects shipped|Technologies used/)).toHaveCount(0);
          await expect(page.getByRole("button", { name: "Clear filters" })).toHaveCount(0);
        });
      }
      test("/cv leaves out the sections it cannot fill", async ({ page }) => {
        await visit(page, "/cv");
        await expect(page.getByRole("heading", { level: 2, name: "Education" })).toBeVisible();
        await expect(page.getByRole("heading", { level: 2, name: /Experience|Skills|Selected projects/ })).toHaveCount(0);
      });
      return;
    }
    for (const list of DETAILS) {
      test(`${list}: the pages it opens hold`, async ({ page }) => {
        // Feedback opens on Pending, and the only entry of "one" is approved.
        await visit(page, list === "/admin/feedback" ? `${list}?tab=all` : list);
        let pages: string[] = [];
        // Some lists load their rows after the page.
        await expect(async () => {
          const links = await page.locator(`main a[href^="${list === "/admin/media/library" ? "/admin/media" : list}/"]`).evaluateAll((all) => all.map((a) => new URL((a as HTMLAnchorElement).href).pathname));
          // Forms, sub-lists and files have their own tests above.
          pages = [...new Set(links)].filter((path) => !/\.\w+$|\/(?:new|create)$/.test(path) && !ADMIN.includes(path)).slice(0, dataset === "one" ? 1 : 2);
          expect(pages.length, "the list links to its rows").toBeGreaterThan(0);
        }).toPass({ timeout: 15_000 });
        for (const path of pages) {
          const errors = await visit(page, path);
          expect([...errors, ...(await problems(page))], path).toEqual([]);
        }
      });
    }
  });
}

if (DATASETS.includes("worst")) {
  test.describe("long values stay readable and usable", () => {
    test.use({ extraHTTPHeaders: { "x-break-data": "worst" } });

    test("a library file that does not load shows a tile that says so", async ({ page }) => {
      await page.goto("/admin/media/library");
      const tiles = page.getByRole("main").getByTitle("Image did not load");
      await expect(async () => {
        // The pictures are lazy, so reach the end of the list first.
        await page.getByRole("main").getByRole("link").last().scrollIntoViewIfNeeded();
        expect(await tiles.count()).toBeGreaterThan(0);
      }).toPass({ timeout: 15_000 });
    });

    for (const width of WIDTHS) {
      test(`a long owner name leaves Sign out on screen at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.goto("/admin");
        await expect(page.getByRole("banner").getByRole("button", { name: "Sign out" })).toBeInViewport({ ratio: 1 });
      });
    }

    test("a long review is cut, and opens", async ({ page }) => {
      await page.goto("/feedback");
      // Found by either label, so it is the same card after the click.
      const card = page.locator("figure").filter({ has: page.getByRole("button", { name: /Read more|Show less/ }) }).first();
      const height = async () => (await card.locator("blockquote").boundingBox())!.height;
      const cut = await height();
      await card.getByRole("button", { name: "Read more" }).click();
      await expect(card.getByRole("button", { name: "Show less" })).toHaveAttribute("aria-expanded", "true");
      expect(await height()).toBeGreaterThan(cut);
    });
  });
}

if (DATASETS.includes("huge")) {
  test.describe("1,284 people", () => {
    test.use({ extraHTTPHeaders: { "x-break-data": "huge" } });

    test("the force logout list pages", async ({ page }) => {
      await page.goto("/admin/sessions");
      const pager = page.getByRole("navigation", { name: "People pagination" });
      await expect(pager).toContainText("Page 1 of");
      await pager.getByRole("link", { name: "Next" }).click();
      await expect(page).toHaveURL(/people=2/);
      await expect(pager).toContainText("Page 2 of");
    });
  });
}
