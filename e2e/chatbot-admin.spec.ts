// Chatbot admin (owner; training as the developer): hub links, training entry CRUD, conversations page and sessions API.
import { execFileSync } from "node:child_process";
import path from "node:path";

import { expect, test, type Page } from "./test";

import { expectAdminNotFound, STORAGE_STATE } from "./helpers";

test.use({ storageState: STORAGE_STATE.owner });

function uniqueId() {
  return `e2e-${test.info().workerIndex}-${Date.now().toString(36)}`;
}

test("the chatbot hub links to conversations and training, for SUPER_ADMIN too", async ({ page }) => {
  await page.goto("/admin/chatbot");
  await expect(page.getByRole("heading", { name: "Chatbot", exact: true })).toBeVisible();
  // SUPER_ADMIN holds manageChatbotTraining (lib/auth/kit-config.ts: it left SUPER_ADMIN_EXCLUDED).
  await expect(page.getByRole("link", { name: "Training Data" })).toBeVisible();

  await page.getByRole("link", { name: "Conversations" }).first().click();
  await expect(page).toHaveURL(/\/admin\/chatbot\/conversations$/);

  const training = await page.goto("/admin/chatbot/training");
  expect(training?.status()).toBe(200);
});

// DEVELOPER and SUPER_ADMIN hold manageChatbotTraining.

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

function seedApprovedFeedback(name: string): string {
  const dataPath = path.join(process.cwd(), "lib/data/index.ts");
  const script = `
    const { repos } = await import(${JSON.stringify(dataPath)});
    const row = await repos.feedback.create({ name: ${JSON.stringify(name)}, email: "training-private@e2e.test", message: "They were a pleasure to work with, start to finish.", status: "APPROVED", rating: 5, roleLine: null, serviceGroupId: null, spamScore: 0, ipHash: null, userAgent: null, notifyStatus: null, thanksStatus: null, rejectedAt: null, avatar: null });
    process.stdout.write("ID:" + row.id);
  `;
  const out = execFileSync(
    process.execPath,
    ["--env-file-if-exists=.env.local", "--conditions=react-server", "--import", "tsx", "--input-type=module", "-e", script],
    { encoding: "utf8" }
  );
  return out.slice(out.lastIndexOf("ID:") + 3).trim();
}

test("approved feedback is added to the Knowledge from its list and removed from the Knowledge page", async ({ page }) => {
  const name = `Training ${uniqueId()}`;
  seedApprovedFeedback(name);
  const list = `/admin/feedback?tab=APPROVED&q=${encodeURIComponent(name)}`;
  await page.goto(list);
  await page.getByRole("button", { name: `Add to training: ${name}` }).click();
  await expect(page.getByRole("listitem").filter({ hasText: name }).getByText("Used for training")).toBeVisible();

  await page.goto(`${list}&training=unused`);
  await expect(page.getByRole("link", { name: new RegExp(`Open feedback from ${name}`) })).toHaveCount(0);

  await page.goto(`/admin/chatbot/knowledge?kind=feedback&q=${encodeURIComponent(name)}`);
  await expect(page.getByText(/\d+ of \d+ Knowledge parts are ready\./)).toBeVisible();
  await expect(page.getByRole("button", { name: "Refresh now" })).toBeVisible();
  const part = page.getByRole("listitem").filter({ hasText: name });
  await expect(part).toContainText("a pleasure to work with");
  await expect(part).not.toContainText("training-private@e2e.test");
  await expect(part.getByRole("link", { name: /^Open original/ })).toHaveAttribute("href", /\/admin\/feedback\//);
  await part.getByRole("button", { name: /^Remove from training/ }).click();
  await expect(page.getByText("Nothing matches these filters.")).toBeVisible();

  // The original stays where it was.
  await page.goto(list);
  await expect(page.getByRole("button", { name: `Add to training: ${name}` })).toBeVisible();
});

test("the conversations page renders", async ({ page }) => {
  await page.goto("/admin/chatbot/conversations");
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Page not found" })).toHaveCount(0);
});

// Inserts through the server-only repos in a child process, like leads.spec.ts.
function seedChatSession(sessionId: string) {
  const dataPath = path.join(process.cwd(), "lib/data/index.ts");
  const script = `
    const { repos } = await import(${JSON.stringify(dataPath)});
    await repos.chat.upsertSession({ sessionId: ${JSON.stringify(sessionId)}, ipHash: null, userAgent: null, pagePath: "/" });
    await repos.chat.addMessage({ sessionId: ${JSON.stringify(sessionId)}, role: "user", content: "hello", tokens: null, latencyMs: null });
  `;
  execFileSync(
    process.execPath,
    ["--env-file-if-exists=.env.local", "--conditions=react-server", "--import", "tsx", "--input-type=module", "-e", script],
    { cwd: process.cwd(), env: process.env },
  );
}

test("the owner deletes a conversation, for a data deletion request", async ({ page }) => {
  // The list shows the first 8 characters, so they must be unique.
  const sessionId = `${Math.random().toString(36).slice(2, 10).padEnd(8, "0")}-e2e-chat`;
  seedChatSession(sessionId);
  await page.goto("/admin/chatbot/conversations");
  const row = page.getByRole("row").filter({ hasText: `${sessionId.slice(0, 8)}...` }).first();
  await expect(row).toBeVisible();
  page.once("dialog", (confirm) => confirm.accept());
  await row.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Conversation deleted.")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("row").filter({ hasText: `${sessionId.slice(0, 8)}...` })).toHaveCount(0);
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
