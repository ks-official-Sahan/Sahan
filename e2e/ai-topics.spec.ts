// Topics (#162): an editor plans the queue, reorders it by button, keyboard and drag, and writes one topic.
// The step route is answered here, so no provider is called; the queue itself is the real one.
import { expect, test, type Page } from "./test";

import { acceptConfirm, flipBlogSwitch, STORAGE_STATE } from "./helpers";

test.describe.configure({ mode: "serial" });

async function addTopic(page: Page, title: string) {
  const form = page.locator("details", { has: page.getByText("Add a topic", { exact: true }) });
  await form.getByText("Add a topic", { exact: true }).click();
  await form.getByLabel("Title").fill(title);
  await form.getByRole("button", { name: "Add topic", exact: true }).click();
  await expect(row(page, title)).toBeVisible();
}

const row = (page: Page, title: string) => page.getByRole("list", { name: "Topics in order" }).getByRole("listitem").filter({ has: page.getByRole("heading", { name: title, exact: true }) });

async function order(page: Page, prefix: string): Promise<string[]> {
  const titles = await page.getByRole("list", { name: "Topics in order" }).getByRole("heading").allTextContents();
  return titles.filter((title) => title.startsWith(prefix)).map((title) => title.slice(prefix.length).trim());
}

async function removeAll(page: Page, prefix: string) {
  for (const name of await order(page, prefix)) {
    await row(page, `${prefix} ${name}`).getByRole("button", { name: /^Remove/ }).click();
    await acceptConfirm(page);
    await expect(row(page, `${prefix} ${name}`)).toHaveCount(0);
  }
}

test.describe("editor", () => {
  test.use({ storageState: STORAGE_STATE.editor });

  test("adds, edits, reorders and removes topics", async ({ page }) => {
    test.setTimeout(90_000);
    const prefix = `E2E ${Date.now()}`;
    await page.goto("/admin/ai/topics");
    await expect(page.getByRole("heading", { name: "Topics", level: 1 })).toBeVisible();
    for (const name of ["One", "Two", "Three"]) await addTopic(page, `${prefix} ${name}`);
    await expect(row(page, `${prefix} One`).getByText("Waiting", { exact: true })).toBeVisible();

    // Button: announced, and focus stays on the moved topic.
    const up = page.getByRole("button", { name: `Move ${prefix} Three up`, exact: true });
    await up.click();
    await expect(page.getByRole("status").filter({ hasText: `${prefix} Three moved to position` })).toHaveCount(1);
    await expect(up).toBeFocused();
    expect(await order(page, prefix)).toEqual(["One", "Three", "Two"]);

    // Keyboard.
    await up.press("Alt+ArrowDown");
    await expect.poll(() => order(page, prefix)).toEqual(["One", "Two", "Three"]);

    // Drag.
    await page.getByRole("heading", { name: `${prefix} Three`, exact: true }).dragTo(row(page, `${prefix} One`));
    await expect.poll(() => order(page, prefix)).toEqual(["Three", "One", "Two"]);
    await expect(async () => {
      await page.reload();
      expect(await order(page, prefix)).toEqual(["Three", "One", "Two"]);
    }).toPass();

    await row(page, `${prefix} One`).getByText("Edit", { exact: false }).first().click();
    await row(page, `${prefix} One`).getByLabel("Title").fill(`${prefix} Uno`);
    await row(page, `${prefix} One`).getByRole("button", { name: "Save topic", exact: true }).click();
    await expect(row(page, `${prefix} Uno`)).toBeVisible();

    await removeAll(page, prefix);
  });
});

test.describe("writing", () => {
  test.use({ storageState: STORAGE_STATE.owner });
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

  test("Write now asks for each step and shows the reason when one fails", async ({ page }) => {
    const prefix = `E2E write ${Date.now()}`;
    const answers = [
      { status: "continue", done: 0, total: 2 },
      { status: "continue", done: 1, total: 2 },
      { status: "failed", error: "Second part: No provider answered." },
    ];
    await page.route("**/api/admin/ai/topics/step", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(answers.shift()) }));
    await page.goto("/admin/ai/topics");
    await addTopic(page, `${prefix} A`);
    const write = row(page, `${prefix} A`).getByRole("button", { name: `Write now: ${prefix} A`, exact: true });
    if (await write.isDisabled()) {
      await removeAll(page, prefix);
      test.skip(true, "the e2e server has no AI provider");
    }
    await write.click();
    await expect(page.getByRole("status").filter({ hasText: `${prefix} A failed. Second part: No provider answered.` })).toHaveCount(1);
    expect(answers).toEqual([]);
    await removeAll(page, prefix);
  });
});

test("the post list filters by what the queue wrote", async ({ browser }) => {
  const page = await browser.newPage({ storageState: STORAGE_STATE.editor });
  await page.goto("/admin/blog");
  // While the page streams in, React's hidden copy of the list sits beside the shown one for a moment.
  await page.getByLabel("Filter by origin", { exact: true }).filter({ visible: true }).selectOption("queue");
  await expect(page).toHaveURL(/from=queue/);
  await expect(page.getByRole("link", { name: "E2E published post", exact: true })).toHaveCount(0);
  await page.close();
});
