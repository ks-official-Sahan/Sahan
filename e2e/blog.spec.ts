import { expect, test, type Page, hydrating } from "./test";

import { STORAGE_STATE } from "./helpers";

// Blog journey: owner creates a draft, publishes, unpublishes and deletes it.
// The editor role only checks it can open the editor without a publish control.
// Never touches an AI control. Each post gets a unique title and slug.

test.use({ storageState: STORAGE_STATE.owner });

const EVENTUAL = { timeout: 30_000, intervals: [1_000, 2_000, 5_000] };

const uniqueId = (workerIndex: number) => `e2e-${workerIndex}-${Date.now().toString(36)}`;

/** Title, slug, category and body: the server requires all four (postInputSchema). */
async function fillRequired(page: Page, title: string, slug: string) {
  await page.getByLabel("Post title").fill(title);
  await page.getByLabel("Slug", { exact: true }).fill(slug);
  await page.getByLabel("Category", { exact: true }).fill("E2E");
  // The sitemap lists only posts over MIN_INDEXABLE_WORDS (300), so the body must clear it.
  await page.getByLabel("Post body").fill(Array.from({ length: 60 }, () => "Notes from the e2e blog journey.").join(" "));
}

/** The list filtered by title, straight from the URL so no debounce is involved. */
async function gotoListFor(page: Page, title: string) {
  await page.goto(`/admin/blog?q=${encodeURIComponent(title)}`);
  await expect(page.getByLabel("Search posts by title")).toHaveValue(title);
}

test("owner creates a draft, publishes, unpublishes and deletes it", async ({ page, request }) => {
  test.setTimeout(180_000);
  const id = uniqueId(test.info().workerIndex);
  const title = `E2E blog ${id}`;
  const slug = id;

  // 1. Save as draft: the create form redirects to the edit page, and the list shows Draft.
  await page.goto("/admin/blog/new");
  await fillRequired(page, title, slug);
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/blog\/(?!new$)[^/]+$/, { timeout: 30_000 });

  await gotoListFor(page, title);
  const row = page.getByRole("row").filter({ hasText: title });
  await expect(row.getByText("Draft", { exact: true })).toBeVisible();

  // Drafts are never public.
  expect((await request.get(`/updates/${slug}`)).status()).toBe(404);

  // 2. Publish from the edit page; the public post, RSS and sitemap pick it up.
  await row.getByRole("link", { name: title }).click();
  await expect(page).toHaveURL(/\/admin\/blog\/(?!new$)[^/]+$/);
  await page.getByRole("button", { name: "Publish now", exact: true }).click();
  await expect(page.getByRole("button", { name: "Move to draft", exact: true })).toBeVisible();

  await expect(async () => {
    const response = await request.get(`/updates/${slug}`);
    expect(response.status()).toBe(200);
    expect(await response.text()).toContain(title);
  }).toPass(EVENTUAL);

  await expect(async () => {
    const rss = await request.get("/rss.xml");
    expect(rss.status()).toBe(200);
    expect(await rss.text()).toContain(`/updates/${slug}`);
  }).toPass(EVENTUAL);

  await expect(async () => {
    const index = await request.get("/sitemap.xml");
    expect(index.status()).toBe(200);
    const locations = [...(await index.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => new URL(match[1]).pathname);
    const bodies = await Promise.all(locations.map(async (path) => (await request.get(path)).text()));
    expect([await index.text(), ...bodies].join("\n")).toContain(`/updates/${slug}`);
  }).toPass(EVENTUAL);

  // 3. Unpublish from the list bulk bar: the public post goes back to 404.
  await gotoListFor(page, title);
  await page.getByLabel(`Select ${title}`).check();
  await page.getByRole("button", { name: "Unpublish", exact: true }).click();
  await expect(page.getByRole("row").filter({ hasText: title }).getByText("Draft", { exact: true })).toBeVisible();

  await expect(async () => {
    expect((await request.get(`/updates/${slug}`)).status()).toBe(404);
  }).toPass(EVENTUAL);

  // 4. Delete from the list bulk bar. The control uses window.confirm, so accept it.
  await gotoListFor(page, title);
  await page.getByLabel(`Select ${title}`).check();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByRole("row").filter({ hasText: title })).toHaveCount(0);
});

test("the editor role can open the new post screen without a publish control", async ({ browser }) => {
  const context = await browser.newContext({ storageState: STORAGE_STATE.editor });
  try {
    const page = hydrating(await context.newPage());
    await page.goto("/admin/blog/new");
    await expect(page.getByLabel("Post title")).toBeVisible();
    await expect(page.getByRole("button", { name: "Save draft", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Publish now", exact: true })).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("an empty title is refused and nothing is created", async ({ page }) => {
  test.setTimeout(120_000);
  const id = uniqueId(test.info().workerIndex);
  await page.goto("/admin/blog/new");
  // Truly empty: the form is noValidate, so the server's title rule is what refuses it.
  await page.getByLabel("Post title").fill("");
  await page.getByLabel("Slug", { exact: true }).fill(id);
  await page.getByLabel("Category", { exact: true }).fill("E2E");
  await page.getByLabel("Post body").fill("Body text for the refused-title check.");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();

  await expect(page.getByText("Some fields need attention.").first()).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/blog\/new$/);

  // Nothing was created under that slug.
  expect((await page.request.get(`/updates/${id}`)).status()).toBe(404);
});

test("a model can be chosen for one post, and a fallback is named", async ({ page }) => {
  // The route is stubbed: no provider is ever called. The fixtures' saved credential makes one configured.
  let sent: { model?: { provider: string; model: string } } = {};
  const content = {
    title: "Stubbed post",
    slug: "stubbed-post",
    excerpt: "Stubbed.",
    bodyMarkdown: "## Stubbed\n\nBody.",
    seoTitle: "Stubbed",
    seoDescription: "Stubbed.",
    topic: "E2E",
    tags: [],
    featuredImageAlt: "",
    contentImages: [],
    answered: { model: "stub-model", fallback: "failed" },
  };
  await page.route("**/api/admin/ai/generate-post", async (route) => {
    sent = route.request().postDataJSON();
    await route.fulfill({ contentType: "text/event-stream", body: `event: content\ndata: ${JSON.stringify(content)}\n\nevent: done\ndata: {}\n\n` });
  });

  await page.goto("/admin/blog/new");
  const picker = page.getByLabel("Model", { exact: true });
  await expect(picker).toHaveValue("");
  await expect(picker.locator("option").first()).toHaveText("Blog chain (default)");
  const chosen = await picker.locator("option").nth(1).getAttribute("value");
  await picker.selectOption(chosen);
  await page.getByLabel("What should this post be about?").fill("A stubbed post");
  await page.getByRole("button", { name: "Generate post" }).click();

  await expect(page.getByText("Your chosen model could not answer, so the blog chain answered. Written by stub-model.")).toBeVisible();
  expect(`${sent.model?.provider}/${sent.model?.model}`).toBe(chosen);

  // The choice is not remembered for the next post.
  await page.goto("/admin/blog/new");
  await expect(page.getByLabel("Model", { exact: true })).toHaveValue("");
});

test("Post sources: the preview is what is sent, a changed source is previewed again, and an item can be removed", async ({ page }) => {
  const digest = "a".repeat(64);
  const changedDigest = "b".repeat(64);
  const bodies: Array<{ sources?: unknown[]; sourcesDigest?: string }> = [];
  const ref = { kind: "work", id: "w1" };
  await page.route("**/api/admin/ai/sources", (route) =>
    route.fulfill({ json: { options: [{ ...ref, label: "Harbour app", detail: "Bookings" }, { kind: "skill", id: "s1", label: "TypeScript" }], unavailable: [] } }),
  );
  await page.route("**/api/admin/ai/sources/preview", (route) =>
    route.fulfill({ json: { text: "Work: Harbour app", digest, items: [{ ...ref, label: "Harbour app", text: "Work: Harbour app" }], dropped: [] } }),
  );
  await page.route("**/api/admin/ai/generate-post", (route) => {
    bodies.push(route.request().postDataJSON());
    const sourcesPreview = { text: "Work: Harbour", digest: changedDigest, items: [{ ...ref, label: "Harbour app", text: "Work: Harbour, renamed" }], dropped: [] };
    return route.fulfill({ status: 409, json: { ok: false, error: "The Post sources changed since you previewed them.", sourcesPreview } });
  });

  await page.goto("/admin/blog/new");
  await page.getByLabel("What should this post be about?").fill("A post with sources");
  await page.getByText("Post sources", { exact: false }).first().click();
  await page.getByLabel("Search sources").fill("harbour");
  await expect(page.getByRole("checkbox", { name: /TypeScript/ })).toHaveCount(0);
  await page.getByRole("checkbox", { name: /Harbour app/ }).check();

  const preview = page.getByRole("group", { name: "Post sources preview" });
  await expect(preview.getByText("Work: Harbour app", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Generate post" }).click();

  await expect(page.getByText("The Post sources changed since you previewed them.")).toBeVisible();
  await expect(preview.getByText("Work: Harbour, renamed")).toBeVisible();
  expect(bodies[0]).toMatchObject({ sources: [ref], sourcesDigest: digest });

  await preview.getByRole("button", { name: "Remove Harbour app" }).click();
  await expect(preview.getByText("Work: Harbour, renamed")).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: /Harbour app/ })).not.toBeChecked();
});

test("a private kind is refused by one-click writing and dropped from a preview", async ({ page }, testInfo) => {
  const headers = { origin: new URL(testInfo.project.use.baseURL ?? "http://localhost:3100").origin };
  const preview = await page.request.post("/api/admin/ai/sources/preview", { headers, data: { sources: [{ kind: "lead", id: "unknown" }] } });
  expect(preview.status()).toBe(200);
  expect(await preview.json()).toMatchObject({ text: "", items: [], dropped: [{ kind: "lead", id: "unknown" }] });
  const generate = await page.request.post("/api/admin/ai/generate-post", {
    headers,
    data: { prompt: "p", tone: "Technical", length: "Short", sources: [{ kind: "lead", id: "unknown" }] },
  });
  expect(generate.status()).toBe(400);
});
