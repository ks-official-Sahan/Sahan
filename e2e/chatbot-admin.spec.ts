// Chatbot admin (owner; training as the developer): hub links, training entry CRUD, conversations page and sessions API.
import { expect, test, type Page } from "./test";

import { expectAdminNotFound, STORAGE_STATE } from "./helpers";

test.use({ storageState: STORAGE_STATE.owner });

function uniqueId() {
  return `e2e-${test.info().workerIndex}-${Date.now().toString(36)}`;
}

test("the chatbot hub links to conversations, and hides training from SUPER_ADMIN", async ({ page }) => {
  await page.goto("/admin/chatbot");
  await expect(page.getByRole("heading", { name: "Chatbot", exact: true })).toBeVisible();
  // SUPER_ADMIN lacks manageChatbotTraining (lib/auth/kit-config.ts SUPER_ADMIN_EXCLUDED).
  await expect(page.getByRole("link", { name: "Manage Training Data" })).toHaveCount(0);

  await page.getByRole("link", { name: "Conversations" }).first().click();
  await expect(page).toHaveURL(/\/admin\/chatbot\/conversations$/);

  await expectAdminNotFound(page, "/admin/chatbot/training");
});

// Only DEVELOPER holds manageChatbotTraining.

// Next keeps the previous route mounted but hidden after a client navigation, so
// the create form's field can still be in the DOM on the edit page.
const answerField = (page: Page) => page.getByLabel("Answer").filter({ visible: true });

test.describe("as the developer", () => {
  test.use({ storageState: STORAGE_STATE.developer });

  test("a training entry can be created, edited and deleted", async ({ page }) => {
    const id = uniqueId();
    const question = `What is the e2e answer ${id}?`;

    await page.goto("/admin/chatbot/training/new");
    await page.getByLabel("Category").fill("FAQ");
    await page.getByLabel("Question").fill(question);
    await answerField(page).fill(`The e2e answer for ${id}.`);
    await page.getByRole("button", { name: "Create Entry" }).click();
    // Success redirects to the list (no toast): the new row is the feedback.
    await expect(page).toHaveURL(/\/admin\/chatbot\/training$/);
    const row = page.getByRole("row").filter({ hasText: question });
    await expect(row).toBeVisible();
    await row.getByRole("link", { name: "Edit" }).click();

    await expect(page.getByRole("heading", { name: "Edit Training Entry" })).toBeVisible();
    const updated = `Updated e2e answer ${id}.`;
    await answerField(page).fill(updated);
    await page.getByRole("button", { name: "Save Changes" }).click();
    // The save revalidates the list and this page before redirecting: allow a busy server time.
    await expect(page).toHaveURL(/\/admin\/chatbot\/training$/, { timeout: 15_000 });
    await row.getByRole("link", { name: "Edit" }).click();
    await expect(answerField(page)).toHaveValue(updated);

    // Delete has no confirm step: the button submits directly.
    await page.getByRole("button", { name: "Delete Entry" }).click();
    await expect(page).toHaveURL(/\/admin\/chatbot\/training$/);
    await expect(page.getByRole("row").filter({ hasText: question })).toHaveCount(0);
  });
});

test("the conversations page renders", async ({ page }) => {
  await page.goto("/admin/chatbot/conversations");
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Page not found" })).toHaveCount(0);
});

test("the owner gets the chatbot sessions JSON", async ({ request }) => {
  const res = await request.get("/api/admin/chatbot/sessions");
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("application/json");
  expect(await res.json()).toBeTruthy();
});

test.describe("without a session", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("the chatbot sessions API answers 404", async ({ request }) => {
    const res = await request.get("/api/admin/chatbot/sessions");
    expect(res.status()).toBe(404);
  });
});

test.describe("editor role", () => {
  test.use({ storageState: STORAGE_STATE.editor });

  // EDITOR has no viewChatHistory (lib/auth/kit-config.ts DEFAULT_GRANTS).
  test("the conversations page is not found for an editor", async ({ page }) => {
    await expectAdminNotFound(page, "/admin/chatbot/conversations");
  });

  test("the sessions API answers 404 for an editor", async ({ request }) => {
    const res = await request.get("/api/admin/chatbot/sessions");
    expect(res.status()).toBe(404);
  });
});
