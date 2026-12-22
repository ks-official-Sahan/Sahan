// The chatbot Playground (#176). Never presses Ask or Run without a stubbed answer: a real one is a paid request.
import { expect, test } from "./test";

import { expectAdminNotFound, STORAGE_STATE } from "./helpers";

test.use({ storageState: STORAGE_STATE.owner });

const ROUTE = "**/api/admin/ai/playground";
const answer = (text: string) => ({ answer: text, sources: [{ title: "Works page", url: "/works" }], model: "e2e-model", search: "Text search", ms: 1500 });

test("unsaved settings go with the question, and the answer shows its sources, model, search and time", async ({ page }) => {
  let sent: { settings: [string, string][]; question: string } | null = null;
  await page.route(ROUTE, async (route) => {
    sent = route.request().postDataJSON();
    await route.fulfill({ json: { ok: true, result: answer("A stubbed answer.") } });
  });
  await page.goto("/admin/chatbot/playground");
  const ask = page.getByRole("region", { name: "Ask a question" });
  await expect(ask).toBeVisible();
  test.skip(await page.getByText("No AI Provider is ready for the chatbot").isVisible(), "needs a chat provider key");

  await page.getByLabel("Personality").fill("Unsaved e2e personality.");
  await ask.getByLabel("Question to try").fill("What do you build?");
  await expect(ask.getByText(/1 AI request to .+/)).toBeVisible();
  await ask.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(ask.getByText("A stubbed answer.")).toBeVisible();
  await expect(ask.getByRole("link", { name: "Works page" })).toHaveAttribute("href", "/works");
  await expect(ask.getByText("e2e-model · Text search · 1.5 s")).toBeVisible();
  expect(sent!.question).toBe("What do you build?");
  expect(sent!.settings).toContainEqual(["personality", "Unsaved e2e personality."]);

  await page.reload();
  await expect(page.getByLabel("Personality")).not.toHaveValue("Unsaved e2e personality.");
});

test("a test question is saved, run beside its last answer and deleted", async ({ page }) => {
  const question = `E2E test question ${test.info().workerIndex}-${Date.now().toString(36)}`;
  await page.route(ROUTE, (route) => route.fulfill({ json: { ok: true, result: answer("The new answer."), previous: answer("The old answer.") } }));
  await page.goto("/admin/chatbot/playground");
  await page.getByLabel("New test question").fill(question);
  await page.getByRole("button", { name: "Save question" }).click();
  const row = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: question }) });
  await expect(row).toBeVisible();

  const run = row.getByRole("button", { name: `Run ${question}` });
  if (await run.isEnabled()) {
    await run.click();
    await expect(row.getByText("The new answer.")).toBeVisible();
    await expect(row.getByText("The old answer.")).toBeVisible();
  }

  page.once("dialog", (dialog) => dialog.accept());
  await row.getByRole("button", { name: `Delete ${question}` }).click();
  await expect(row).toHaveCount(0);
});

test("the attack set says it costs money and asks before it starts", async ({ page }) => {
  let requests = 0;
  await page.route(ROUTE, (route) => {
    requests += 1;
    return route.abort();
  });
  await page.goto("/admin/chatbot/playground");
  const attacks = page.getByRole("region", { name: "Attack set" });
  await expect(attacks.getByText("It costs money")).toBeVisible();
  const start = attacks.getByRole("button", { name: "Run the attack set" });
  test.skip(!(await start.isEnabled()), "needs a chat provider key");
  const asked = page.waitForEvent("dialog").then(async (dialog) => {
    const message = dialog.message();
    await dialog.dismiss();
    return message;
  });
  await start.click();
  expect(await asked).toMatch(/costs money\. \d+ AI requests/);
  expect(requests).toBe(0);
});

test.describe("without the permission", () => {
  test.use({ storageState: STORAGE_STATE.editor });

  test("the page and its route do not exist", async ({ page }) => {
    await expectAdminNotFound(page, "/admin/chatbot/playground");
    const response = await page.request.post("/api/admin/ai/playground", { data: { settings: [], question: "Hi" } });
    expect(response.status()).toBe(404);
  });
});
