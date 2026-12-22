// The contact form inside the chat, and the link from its lead to the conversation.
import { execFileSync } from "node:child_process";
import path from "node:path";

import AxeBuilder from "@axe-core/playwright";

import { STORAGE_STATE } from "./helpers";
import { expect, test } from "./test";

test.describe("visitor", () => {
  test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 360, height: 740 } });

  test("the form is sent from the keyboard on a phone, and its contents never go to the chat", async ({ page }) => {
    await page.route("https://challenges.cloudflare.com/**", (route) => route.abort());
    let sent: Record<string, unknown> | undefined;
    const chatPosts: string[] = [];
    await page.route("**/api/chat", (route) => {
      chatPosts.push(route.request().postData() ?? "");
      return route.fulfill({ json: { response: "ok" } });
    });
    // A real send needs a solved Turnstile and TURNSTILE_SECRET, so the answer is stubbed.
    await page.route("**/api/chat/contact", (route) => {
      sent = route.request().postDataJSON();
      return route.fulfill({ json: { ok: true } });
    });

    await page.goto("/");
    const launcher = page.getByRole("button", { name: "Open chat" });
    const shown = await launcher.waitFor({ timeout: 5000 }).then(() => true, () => false);
    test.skip(!shown, "the chat widget needs an AI provider on this server");
    await launcher.click();
    const chat = page.getByRole("dialog", { name: "Chat" });
    await chat.getByRole("button", { name: "Send Sahan a message" }).press("Enter");
    await expect(chat.getByLabel("Your name")).toBeFocused();

    // Sending it empty moves to the first field that needs attention.
    await chat.getByRole("button", { name: "Send to Sahan" }).press("Enter");
    await expect(chat.getByText("Enter your name.")).toBeVisible();
    await expect(chat.getByLabel("Your name")).toBeFocused();

    const axe = await new AxeBuilder({ page }).include("#chat-widget-panel").analyze();
    expect(axe.violations).toEqual([]);

    await page.keyboard.type("Ada");
    await page.keyboard.press("Tab");
    await page.keyboard.type("ada@example.com");
    await page.keyboard.press("Tab");
    await page.keyboard.type("I would like to hire you.");
    await chat.getByRole("button", { name: "Send to Sahan" }).press("Enter");
    await expect(chat.getByText(/Your message was sent/)).toBeFocused();
    expect(sent).toMatchObject({ name: "Ada", email: "ada@example.com", message: "I would like to hire you." });
    expect(chatPosts).toEqual([]);
  });
});

test.describe("owner", () => {
  test.use({ storageState: STORAGE_STATE.owner });

  test("a lead from the chat links to its conversation", async ({ page }) => {
    const sessionId = `${Math.random().toString(36).slice(2, 10).padEnd(8, "0")}-e2e-form`;
    const file = (name: string) => JSON.stringify(path.join(process.cwd(), name));
    const script = `
      const { repos } = await import(${file("lib/data/index.ts")});
      const { createInquiry } = await import(${file("lib/inquiries/service.ts")});
      await repos.chat.upsertSession({ sessionId: ${JSON.stringify(sessionId)}, ipHash: null, userAgent: null, pagePath: "/" });
      const lead = await createInquiry({ name: "E2E chat lead", email: "chat-lead@example.com", message: "Sent from the chat form.", source: "chatbot", spamScore: 0 });
      await repos.chat.linkInquiry(${JSON.stringify(sessionId)}, lead.id);
      console.log(lead.id);
    `;
    const out = execFileSync(
      process.execPath,
      ["--env-file-if-exists=.env.local", "--conditions=react-server", "--import", "tsx", "--input-type=module", "-e", script],
      { cwd: process.cwd(), env: process.env, encoding: "utf8" },
    );
    await page.goto(`/admin/leads/${out.trim().split("\n").pop()}`);
    await expect(page.getByRole("link", { name: "View the conversation" })).toHaveAttribute("href", `/admin/chatbot/conversations/${sessionId}`);
  });
});
