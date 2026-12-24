// One real conversation: the widget, /api/chat, the Knowledge search and the stored messages.
// The model is the stand-in from scripts/e2e-chat-model.mjs, which counts the questions it was sent.
import { execFileSync } from "node:child_process";
import path from "node:path";

import AxeBuilder from "@axe-core/playwright";

import { STORAGE_STATE } from "./helpers";
import { expect, hydrating, test } from "./test";

test.use({ storageState: { cookies: [], origins: [] } });

// The daily check fills the Knowledge; this puts in the owner's part, which every question gets, without waiting for it.
function fillOwnerKnowledge() {
  const syncPath = path.join(process.cwd(), "lib/chatbot/knowledge/sync.ts");
  const script = `
    const { realDeps, syncKnowledge } = await import(${JSON.stringify(syncPath)});
    await realDeps.inTx((tx) => syncKnowledge(tx, "owner"));
  `;
  execFileSync(
    process.execPath,
    ["--env-file-if-exists=.env.local", "--conditions=react-server", "--import", "tsx", "--input-type=module", "-e", script],
    { cwd: process.cwd(), env: process.env },
  );
}

test("a second message continues the conversation, with sources, and the team can read it", async ({ page, browser }) => {
  // Two replies, an accessibility scan and an admin page in a second browser: more than 30 s on a busy machine.
  test.slow();
  fillOwnerKnowledge();
  await page.goto("/");
  await page.getByRole("button", { name: "Open chat" }).click();
  const chat = page.getByRole("dialog", { name: "Chat" });
  const ask = async (question: string) => {
    await chat.getByLabel("Message", { exact: true }).fill(question);
    const request = page.waitForRequest("**/api/chat");
    await chat.getByRole("button", { name: "Send message" }).click();
    return ((await request).postDataJSON() as { sessionId: string }).sessionId;
  };

  const sessionId = await ask("What do you work on?");
  const firstReply = await chat.getByText("get in touch").or(chat.getByText("This is question 1.")).first().innerText();
  test.skip(!firstReply.includes("question 1"), "needs the stand-in model of scripts/e2e-local.mjs");
  await expect(chat.locator("[data-chat-sources]").getByRole("link").first()).toHaveAttribute("href", "/about");
  await expect(chat.locator("[data-chat-partial]")).toHaveCount(0);

  // The model is told the first question again only when the server accepts this browser as the one that asked it.
  expect(await ask("And since when?")).toBe(sessionId);
  await expect(chat.getByText("This is question 2.")).toBeVisible();
  await expect(chat.locator("[data-chat-partial]")).toHaveCount(0);
  await expect(chat.locator("[data-chat-sources]")).toHaveCount(2);

  const axe = await new AxeBuilder({ page }).include("#chat-widget-panel").analyze();
  expect(axe.violations).toEqual([]);

  const owner = await browser.newContext({ storageState: STORAGE_STATE.owner });
  try {
    const admin = hydrating(await owner.newPage());
    await admin.goto(`/admin/chatbot/conversations/${sessionId}`);
    await expect(admin.getByText("What do you work on?")).toBeVisible();
    await expect(admin.getByText("And since when?")).toBeVisible();
    await expect(admin.getByText("This is question 1.")).toBeVisible();
    await expect(admin.getByText("This is question 2.")).toBeVisible();
  } finally {
    await owner.close();
  }
});

test("another browser cannot continue a conversation it did not start", async ({ playwright, baseURL }) => {
  const sessionId = crypto.randomUUID();
  const post = async (message: string) => {
    const browser = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
    const response = await browser.post("/api/chat", { headers: { origin: new URL(baseURL!).origin }, data: { sessionId, message } });
    const body = await response.text();
    await browser.dispose();
    return body;
  };
  const first = await post("My project is called Bluebird.");
  test.skip(!first.includes("question 1"), "needs the stand-in model of scripts/e2e-local.mjs");
  expect(await post("What is my project called?")).toContain("question 1");
});
