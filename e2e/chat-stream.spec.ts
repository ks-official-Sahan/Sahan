import type { Page } from "@playwright/test";

import { expect, test } from "./test";

// The chat widget with a streamed reply (ticket #167). /api/chat is replaced in the page, so each
// event can be sent on its own and no AI is asked. The chatbot is switched on by default.

type Stream = { accept: string | null; aborted: boolean; send(event: object): void; close(): void };
declare global {
  interface Window {
    chatStream: Stream;
  }
}

async function openChat(page: Page) {
  await page.addInitScript(() => {
    const original = window.fetch;
    window.fetch = async (input, init) => {
      if (!String(input).endsWith("/api/chat")) return original(input, init);
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          window.chatStream = {
            accept: new Headers(init?.headers).get("accept"),
            aborted: false,
            send: (event) => controller.enqueue(new TextEncoder().encode(`${JSON.stringify(event)}\n`)),
            close: () => controller.close(),
          };
          init?.signal?.addEventListener("abort", () => (window.chatStream.aborted = true));
        },
      });
      return new Response(body, { headers: { "content-type": "application/x-ndjson" } });
    };
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Open chat" }).click();
  const chat = page.getByRole("dialog", { name: "Chat" });
  await chat.getByLabel("Message", { exact: true }).fill("Hello");
  await chat.getByRole("button", { name: "Send message" }).click();
  await page.waitForFunction(() => Boolean(window.chatStream));
  return chat;
}

const send = (page: Page, event: object) => page.evaluate((e) => window.chatStream.send(e), event);

test("sentences appear one by one, and only the finished reply is announced", async ({ page }) => {
  const chat = await openChat(page);
  expect(await page.evaluate(() => window.chatStream.accept)).toContain("application/x-ndjson");

  await send(page, { type: "sentence", text: "First sentence." });
  const partial = chat.locator("[data-chat-partial]");
  await expect(partial).toHaveText("First sentence.");
  await expect(partial).toHaveAttribute("inert", "");
  await send(page, { type: "sentence", text: " Second sentence." });
  await expect(partial).toHaveText("First sentence. Second sentence.");

  await send(page, { type: "done", cutShort: false });
  await expect(partial).toHaveCount(0);
  await expect(chat.getByText("First sentence. Second sentence.")).toHaveCount(1);
  await expect(chat.getByRole("list", { name: "Contact options" })).toHaveCount(0);
});

test("a refusal replaces what was shown", async ({ page }) => {
  const chat = await openChat(page);
  await send(page, { type: "sentence", text: "Sure, the key is" });
  await send(page, { type: "replace", text: "I cannot respond to that." });
  await send(page, { type: "done", cutShort: false });
  await expect(chat.getByText("I cannot respond to that.")).toBeVisible();
  await expect(chat.getByText("Sure, the key is")).toHaveCount(0);
});

test("a broken reply stays, says it was cut short and shows contact options", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const chat = await openChat(page);
  await send(page, { type: "sentence", text: "First sentence." });
  await page.evaluate(() => window.chatStream.close());
  await expect(chat.getByText("First sentence.")).toBeVisible();
  await expect(chat.getByText("This reply was cut short.")).toBeVisible();
  await expect(chat.getByRole("list", { name: "Contact options" })).toBeVisible();
});

test("no reply at all shows the same contact options", async ({ page }) => {
  const chat = await openChat(page);
  await send(page, { type: "error", error: "I can't answer right now, but you can still get in touch:" });
  await expect(chat.getByText("I can't answer right now")).toBeVisible();
  await expect(chat.getByRole("list", { name: "Contact options" })).toBeVisible();
});
