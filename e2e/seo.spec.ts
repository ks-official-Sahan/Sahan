import { expect, test } from "./test";

import { E2E_POSTS } from "./data";

// SEO and agent-facing surfaces, anonymous. Sources: app/robots.txt/route.ts,
// app/sitemap.xml/route.ts (sitemap index) with app/sitemaps/sitemap.ts (urlset
// files), app/rss.xml/route.ts, app/llms.txt/route.ts, app/md/*, proxy.ts
// Markdown negotiation, app/.well-known/api-catalog/route.ts,
// app/.well-known/security.txt/route.ts.

test("robots.txt is plain text with Sitemap and Content-Signal and closes /api/", async ({ request }) => {
  const response = await request.get("/robots.txt");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("text/plain");
  const body = await response.text();
  expect(body).toContain("Sitemap:");
  expect(body).toContain("Content-Signal:");
  expect(body).toContain("Disallow: /api/");
  // Deliberate: /admin is not listed (the admin answers 404 until unlocked).
  expect(body).not.toContain("Disallow: /admin");
});

test("sitemap.xml is an index of urlset files that include the home URL and no admin", async ({ request }) => {
  const index = await request.get("/sitemap.xml");
  expect(index.status()).toBe(200);
  expect(index.headers()["content-type"]).toContain("application/xml");
  const indexXml = await index.text();
  expect(indexXml).toContain("<sitemapindex");
  expect(indexXml).not.toContain("/admin");

  const firstLoc = /<loc>([^<]+\/sitemaps\/sitemap\/first\.xml)<\/loc>/.exec(indexXml)?.[1];
  expect(firstLoc).toBeTruthy();
  const file = await request.get(new URL(firstLoc!).pathname);
  expect(file.status()).toBe(200);
  const xml = await file.text();
  expect(xml).toContain("<urlset");
  // The home entry is the bare origin (with or without a trailing slash).
  expect(xml).toMatch(/<loc>https?:\/\/[^<\/]+\/?<\/loc>/);
  expect(xml).not.toContain("/admin");
});

test("rss.xml is a feed with the published post and without the draft", async ({ request }) => {
  const response = await request.get("/rss.xml");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("application/rss+xml");
  const body = await response.text();
  expect(body).toContain("<rss");
  expect(body).toContain(E2E_POSTS.published.slug);
  expect(body).not.toContain(E2E_POSTS.draft.slug);
});

test("llms.txt is served as plain text markdown", async ({ request }) => {
  const response = await request.get("/llms.txt");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("text/plain");
  expect((await response.text()).trim().length).toBeGreaterThan(0);
});

test("humans.txt names the developer as plain text", async ({ request }) => {
  const response = await request.get("/humans.txt");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("text/plain");
  expect(await response.text()).toContain("Developer: Sahan Sachintha");
});

test("Accept: text/markdown on / returns the Markdown twin; normal Accept returns HTML", async ({ request }) => {
  const markdown = await request.get("/", { headers: { accept: "text/markdown" } });
  expect(markdown.status()).toBe(200);
  expect(markdown.headers()["content-type"]).toContain("text/markdown");
  expect(markdown.headers()["x-robots-tag"]).toBe("noindex");
  expect((await markdown.text()).trim().length).toBeGreaterThan(0);

  const html = await request.get("/", { headers: { accept: "text/html" } });
  expect(html.status()).toBe(200);
  expect(html.headers()["content-type"]).toContain("text/html");
});

test("Accept: text/markdown on a published post returns its Markdown twin", async ({ request }) => {
  const markdown = await request.get(`/updates/${E2E_POSTS.published.slug}`, { headers: { accept: "text/markdown" } });
  expect(markdown.status()).toBe(200);
  expect(markdown.headers()["content-type"]).toContain("text/markdown");
  const body = await markdown.text();
  expect(body).toContain(`# ${E2E_POSTS.published.title}`);
  expect(body).not.toMatch(/<[a-z][^>]*>/i);
});

test("/md routes answer Markdown directly and 404 unknown posts as Markdown", async ({ request }) => {
  const home = await request.get("/md");
  expect(home.status()).toBe(200);
  expect(home.headers()["content-type"]).toContain("text/markdown");

  const missing = await request.get("/md/updates/does-not-exist-e2e");
  expect(missing.status()).toBe(404);
  expect(missing.headers()["content-type"]).toContain("text/markdown");
  expect(missing.headers()["x-robots-tag"]).toBe("noindex");
});

test("api-catalog is an RFC 9727 linkset served as JSON", async ({ request }) => {
  const response = await request.get("/.well-known/api-catalog");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("application/linkset+json");
  expect(response.headers()["access-control-allow-origin"]).toBe("*");
  const json = (await response.json()) as { linkset: Array<{ anchor: string }> };
  const anchors = json.linkset.map((entry) => new URL(entry.anchor).pathname);
  expect(anchors).toEqual(["/api/content/v1", "/api/github/v1"]);
});

test("security.txt is RFC 9116 plain text with a contact and an expiry under a year ahead", async ({ request }) => {
  const response = await request.get("/.well-known/security.txt");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toBe("text/plain; charset=utf-8");
  const body = await response.text();
  expect(body).toMatch(/^Contact: https?:\/\/\S+\/contact$/m);
  expect(body).toMatch(/^Canonical: https?:\/\/\S+\/\.well-known\/security\.txt$/m);
  const expires = /^Expires: (\S+)$/m.exec(body)?.[1] ?? "";
  const daysAhead = (new Date(expires).getTime() - Date.now()) / 86_400_000;
  expect(daysAhead).toBeGreaterThan(100);
  expect(daysAhead).toBeLessThan(365);
  // The top-level fallback path serves the same file.
  const legacy = await request.get("/security.txt");
  expect(legacy.status()).toBe(200);
  expect(await legacy.text()).toMatch(/^Contact: /m);
});

test("home has canonical, og:title, og:image and parseable JSON-LD", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(1);
  await expect(page.locator('meta[property="og:title"]')).toHaveCount(1);
  await expect(page.locator('meta[property="og:image"]')).toHaveCount(1);

  const scripts = await page.locator('script[type="application/ld+json"]').allTextContents();
  expect(scripts.length).toBeGreaterThan(0);
  for (const text of scripts) expect(() => JSON.parse(text)).not.toThrow();
});

test("published post sets og:type article and a canonical to /updates/<slug>", async ({ page }) => {
  await page.goto(`/updates/${E2E_POSTS.published.slug}`);
  await expect(page.locator('meta[property="og:type"]')).toHaveAttribute("content", "article");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", new RegExp(`/updates/${E2E_POSTS.published.slug}/?$`));
});

test("project page has CreativeWork JSON-LD with language, keywords and a breadcrumb", async ({ page }) => {
  await page.goto("/works");
  const href = await page.locator('main a[href^="/works/"]').first().getAttribute("href");
  expect(href).toBeTruthy();
  await page.goto(href!);

  const blocks = (await page.locator('script[type="application/ld+json"]').allTextContents()).flatMap((text) => JSON.parse(text));
  const work = blocks.find((block) => block["@type"] === "CreativeWork");
  expect(work).toBeTruthy();
  expect(work.inLanguage).toBe("en");
  expect(work.url).toMatch(new RegExp(`${href}$`));
  // keywords comes from the project's tech list; seeded projects carry one.
  if (work.keywords !== undefined) expect(typeof work.keywords).toBe("string");
  expect(blocks.some((block) => block["@type"] === "BreadcrumbList")).toBe(true);
});
