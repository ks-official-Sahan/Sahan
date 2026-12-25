// Writing a post in steps: the Outline (ticket #154) and its sections (#155). The blog AI card needs the blog AI switch and a usable
// provider; the fixtures' saved Mistral credential is a fake one, so the card shows but no real call could
// work. Every AI request of the page is answered here by page.route, so none reaches the server or a provider.
// The switch is site-wide: this spec runs in the serial "global" project and puts it back.
import { expect, hydrating, test, type Page } from "./test";

import { flipBlogSwitch, STORAGE_STATE } from "./helpers";

test.use({ storageState: STORAGE_STATE.owner });
test.describe.configure({ mode: "serial" });

let flipped = false;

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage({ storageState: STORAGE_STATE.owner });
  await page.goto("/admin/ai/blog");
  if (!(await page.getByRole("checkbox", { name: "Blog AI assistant is on", exact: true }).isChecked())) {
    await flipBlogSwitch(page);
    flipped = true;
  }
  await page.close();
});

test.afterAll(async ({ browser }) => {
  if (!flipped) return;
  const page = await browser.newPage({ storageState: STORAGE_STATE.owner });
  await flipBlogSwitch(page);
  await page.close();
});

/** Answers the planning request with a failure; the server never sees it. */
async function fakePlanning(page: Page) {
  await page.route("**/api/admin/ai/writing/outline", (route) =>
    route.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ ok: false, error: "No AI provider returned an Outline." }) })
  );
}

// By role: while the page streams, a hidden copy of the field also has the label.
const heading = (page: Page, n: number) => page.getByRole("textbox", { name: `Heading of section ${n}`, exact: true });

async function headings(page: Page): Promise<string[]> {
  return page.getByRole("list", { name: "Outline sections" }).locator("input").evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));
}

async function saveOutline(page: Page) {
  await page.getByRole("button", { name: "Save Outline", exact: true }).click();
  await expect(page.getByText("Outline saved.", { exact: true })).toBeVisible();
}

/** Starts a draft from the new-post page and lands on its edit page with an empty Outline. */
async function startDraft(page: Page, brief: string) {
  await page.goto("/admin/blog/new");
  await page.getByLabel("What should this post be about?", { exact: true }).fill(brief);
  await page.getByRole("button", { name: "Write the Outline yourself", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/blog\/(?!new$)[^/]+$/, { timeout: 30_000 });
  await expect(page.getByRole("region", { name: "Outline", exact: true })).toBeVisible();
}

test("Short keeps one-click generation, Medium and Long open the steps", async ({ page }) => {
  await page.goto("/admin/blog/new");
  const length = page.getByLabel("Length", { exact: true });
  const oneClick = page.getByRole("button", { name: "Generate post", exact: true });
  const plan = page.getByRole("button", { name: "Plan the Outline", exact: true });
  for (const value of ["Medium", "Long"]) {
    await length.selectOption(value);
    await expect(plan).toBeVisible();
    await expect(oneClick).toBeHidden();
  }
  await length.selectOption("Short");
  await expect(oneClick).toBeVisible();
  await expect(plan).toBeHidden();
});

test("a writer builds, reorders and saves an Outline, and it is there after a reload", async ({ page }) => {
  test.setTimeout(90_000);
  await fakePlanning(page);
  const brief = `E2E outline ${Date.now()}`;
  await startDraft(page, brief);
  await expect(page.getByLabel("What should this post be about?", { exact: true })).toHaveValue(brief);

  for (const [i, name] of ["One", "Two", "Three"].entries()) {
    await page.getByRole("button", { name: "Add section", exact: true }).click();
    await expect(heading(page, i + 1)).toBeFocused();
    await heading(page, i + 1).fill(name);
  }
  await page.getByLabel("Notes for section 2", { exact: true }).fill("Keep it short");

  // Button, with the move announced and the focus kept on the moved section.
  await page.getByRole("button", { name: "Move Three up", exact: true }).click();
  await expect(page.getByText("Three moved to position 2 of 3.", { exact: true })).toBeAttached();
  await expect(page.getByRole("button", { name: "Move Three up", exact: true })).toBeFocused();
  expect(await headings(page)).toEqual(["One", "Three", "Two"]);

  // Keyboard.
  await heading(page, 3).press("Alt+ArrowUp");
  await expect(page.getByText("Two moved to position 2 of 3.", { exact: true })).toBeAttached();
  expect(await headings(page)).toEqual(["One", "Two", "Three"]);

  // Drag by the handle. Both rows must be on screen first: scrolling to the target while the button is down ends the drag.
  const items = page.getByRole("list", { name: "Outline sections" }).getByRole("listitem");
  await page.setViewportSize({ width: 1280, height: 1100 });
  await items.nth(1).evaluate((item) => item.scrollIntoView({ block: "center", behavior: "instant" }));
  await items.nth(2).getByTitle("Drag to reorder").dragTo(items.nth(0));
  await expect(page.getByText("Three moved to position 1 of 3.", { exact: true })).toBeAttached();
  await saveOutline(page);

  await page.reload();
  await expect(heading(page, 1)).toHaveValue("Three");
  expect(await headings(page)).toEqual(["Three", "One", "Two"]);
  await expect(page.getByLabel("Notes for section 3", { exact: true })).toHaveValue("Keep it short");

  // A failed plan says so and changes nothing.
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Plan it again", exact: true }).click();
  await expect(page.getByText("No AI provider returned an Outline.", { exact: true })).toBeVisible();
  expect(await headings(page)).toEqual(["Three", "One", "Two"]);
});

test("a second editor's save is not overwritten without asking", async ({ page, context }) => {
  test.setTimeout(90_000);
  await startDraft(page, `E2E outline conflict ${Date.now()}`);
  await page.getByRole("button", { name: "Add section", exact: true }).click();
  await heading(page, 1).fill("Start");
  await saveOutline(page);

  const other = hydrating(await context.newPage());
  await other.goto(page.url());
  await expect(heading(other, 1)).toHaveValue("Start");
  await heading(other, 1).fill("Theirs");
  await saveOutline(other);

  await heading(page, 1).fill("Mine");
  await page.getByRole("button", { name: "Save Outline", exact: true }).click();
  const choice = page.getByRole("alertdialog", { name: "Two versions of the Outline", exact: true });
  await expect(choice).toBeVisible();
  // Nothing is lost while the question is open.
  await expect(heading(page, 1)).toHaveValue("Mine");
  await other.reload();
  await expect(heading(other, 1)).toHaveValue("Theirs");

  await choice.getByRole("button", { name: "Load their version", exact: true }).click();
  await expect(heading(page, 1)).toHaveValue("Theirs");
  await other.close();
});

test("the planning route refuses an unknown session and a visitor, before any model is asked", async ({ page, browser }) => {
  await page.goto("/admin/blog");
  const post = (target: Page) =>
    target.evaluate(async () =>
      (await fetch("/api/admin/ai/writing/outline", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId: "nope", version: 1 }) })).status
    );
  expect(await post(page)).toBe(404);

  const visitor = await browser.newPage({ storageState: { cookies: [], origins: [] } });
  await visitor.goto("/");
  expect(await post(visitor)).toBe(404);
  await visitor.close();
});

test("sections are asked for one at a time, in order, and a failed one can be retried", async ({ page }) => {
  test.setTimeout(90_000);
  await startDraft(page, `E2E sections ${Date.now()}`);
  for (const [i, name] of ["One", "Two"].entries()) {
    await page.getByRole("button", { name: "Add section", exact: true }).click();
    await heading(page, i + 1).fill(name);
  }
  await saveOutline(page);

  // The stored session, as the route would answer it: only the section's state and text are made up.
  type Section = { id: string; heading: string; state: string; writtenBy: string | null; error: string | null };
  const ids = ["a", "b"];
  const states: Section[] = ["One", "Two"].map((name, i) => ({ id: ids[i]!, heading: name, state: "waiting", writtenBy: null, error: null }));
  let open = 0;
  let failTwo = true;
  const asked: string[] = [];
  await page.route("**/api/admin/ai/writing/section", async (route) => {
    open += 1;
    expect(open).toBe(1);
    const { sessionId, version } = route.request().postDataJSON() as { sessionId: string; version: number };
    const next = states.find((section) => section.state !== "done")!;
    asked.push(next.heading);
    const fails = next.heading === "Two" && failTwo;
    Object.assign(next, fails ? { state: "failed", error: "No AI provider returned this section in time. Try again." } : { state: "done", writtenBy: "fake/fake-1", error: null });
    const writing = {
      id: sessionId,
      version,
      settings: { brief: await page.getByLabel("What should this post be about?", { exact: true }).inputValue(), instructions: "", reference: "", tone: "Professional", length: "Medium", model: null },
      sources: [],
      sections: states.map((section) => ({ ...section, notes: "", version: 1 })),
    };
    open -= 1;
    if (fails) return route.fulfill({ status: 502, json: { ok: false, error: next.error, latest: writing } });
    // The post's version on the page, or the page would rightly say it changed somewhere else.
    const before = await page.locator('input[name="updatedAt"]').inputValue();
    const html = `<h2>${next.heading}</h2><p>Text of ${next.heading}.</p>`;
    const sections = states.map(({ id, heading: name, state }) => ({ id, writtenAs: state === "done" && id !== next.id ? name : null }));
    return route.fulfill({ json: { ok: true, writing, sectionId: next.id, mentions: next.heading === "Two" ? [{ kind: "lead", id: "x", found: "name" }] : [], post: { placement: { sectionId: next.id, html, sections }, before, after: new Date().toISOString() } } });
  });

  const area = page.getByRole("region", { name: "Sections", exact: true });
  await area.getByRole("button", { name: "Write the sections", exact: true }).click();
  await expect(area.getByText("1 of 2 written", { exact: true })).toBeVisible();
  await expect(area.getByRole("alert")).toContainText("No AI provider returned this section in time.");
  await expect(area.getByText("Written by fake/fake-1", { exact: true })).toBeVisible();
  await expect(page.locator(".ProseMirror")).toContainText("Text of One.");

  failTwo = false;
  await area.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(area.getByText("2 of 2 written", { exact: true })).toBeVisible();
  await expect(page.locator(".ProseMirror")).toContainText("Text of Two.");
  // Only the text that names a private source is warned about.
  await expect(area.getByRole("alert")).toHaveText('The new text of "Two" may name or link a private source. Read it before you publish.');
  expect(asked).toEqual(["One", "Two", "Two"]);
});

test("the section route refuses an unknown session and a visitor", async ({ page, browser }) => {
  await page.goto("/admin/blog");
  const post = (target: Page) =>
    target.evaluate(async () =>
      (await fetch("/api/admin/ai/writing/section", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId: "nope", version: 1 }) })).status
    );
  expect(await post(page)).toBe(404);
  const visitor = await browser.newPage({ storageState: { cookies: [], origins: [] } });
  await visitor.goto("/");
  expect(await post(visitor)).toBe(404);
  await visitor.close();
});
