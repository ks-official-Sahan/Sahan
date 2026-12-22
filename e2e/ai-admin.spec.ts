// AI section of the admin menu, per role, the AI overview (#132) and the Activity log (#133). #146 and #147 extend this file.
import { expect, test } from "./test";

import { totpAt } from "../packages/auth-kit/src/mfa/totp";

import { expectAdminNotFound, STORAGE_STATE } from "./helpers";

test.describe("super admin", () => {
  test.use({ storageState: STORAGE_STATE.owner });

  test("sees the AI group with Overview and Chatbot; Overview is marked only on its own page", async ({ page }) => {
    await page.goto("/admin/ai");
    await expect(page.getByRole("heading", { name: "AI overview", exact: true })).toBeVisible();
    await expect(page.locator('a[href="/admin/ai"]').first()).toHaveAttribute("aria-current", "page");

    await page.goto("/admin/chatbot");
    await expect(page.locator('a[href="/admin/ai"]').first()).not.toHaveAttribute("aria-current", "page");
    await expect(page.locator('a[href="/admin/chatbot"]').first()).toBeVisible();
  });

  test("Blog writer and Chatbot settings are in the AI group and open their pages", async ({ page }) => {
    await page.goto("/admin/ai/blog");
    await expect(page.getByRole("heading", { name: "Blog writer", level: 1 })).toBeVisible();
    await expect(page.locator('a[href="/admin/ai/blog"]').first()).toHaveAttribute("aria-current", "page");

    await page.goto("/admin/chatbot/settings");
    await expect(page.getByRole("heading", { name: "Chatbot settings", level: 1 })).toBeVisible();
    await expect(page.locator('a[href="/admin/chatbot/settings"]').first()).toBeVisible();
  });

  test("Activity is in the AI group and its filters take only known values", async ({ page }) => {
    await page.goto("/admin/ai/activity");
    await expect(page.getByRole("heading", { name: "AI activity", exact: true })).toBeVisible();
    await expect(page.locator('a[href="/admin/ai/activity"]').first()).toHaveAttribute("aria-current", "page");
    await expect(page.locator('a[href="/admin/ai"]').first()).not.toHaveAttribute("aria-current", "page");

    // An unknown purpose and a malformed provider are dropped, not sent to the database: the page still renders.
    await page.goto("/admin/ai/activity?purpose=admin&provider=x%20y&before=bad");
    await expect(page.getByRole("heading", { name: "AI activity", exact: true })).toBeVisible();
    await expect(page.getByLabel("Purpose", { exact: true })).toHaveValue("");
    await expect(page.getByLabel("Provider", { exact: true })).toHaveValue("");

    await page.goto("/admin/ai/activity?purpose=chat&result=failed");
    await expect(page.getByLabel("Purpose", { exact: true })).toHaveValue("chat");
    await expect(page.getByLabel("Result", { exact: true })).toHaveValue("failed");
  });

  test("an authenticator check opens the window, a provider switched off stays off after a reload, and Lock now ends the window", async ({ page }) => {
    const secret = process.env.E2E_TOTP_SECRET;
    test.skip(!secret, "needs the run's authenticator secret");
    await page.goto("/admin/ai");
    // The window may already be open from an earlier check in this session.
    const unlock = page.getByRole("button", { name: "Unlock with a check" });
    if (await unlock.isVisible()) {
      await unlock.click();
      // The next 30 s window: the sign-in at setup may already have used this one.
      await page.getByLabel("Authenticator code").fill(totpAt(secret!, Date.now() + 30_000));
    }
    await expect(page.getByRole("timer")).toBeVisible();
    // Same window: a one-time code works once, so one test covers unlocking and switching.
    await page.goto("/admin/ai/providers");
    // Groq has no key on the e2e server, so it sits in the collapsed "Not configured" group.
    await page.getByText(/^Not configured \(/).click();
    const toggle = page.getByRole("switch", { name: "Groq", exact: true });
    await expect(toggle).toBeChecked();
    page.once("dialog", (dialog) => void dialog.accept());
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await page.reload();
    // A reload closes the group again.
    await page.getByText(/^Not configured \(/).click();
    await expect(toggle).not.toBeChecked();
    page.once("dialog", (dialog) => void dialog.accept());
    await toggle.click();
    await expect(toggle).toBeChecked();

    await page.getByRole("button", { name: "Lock now" }).click();
    await expect(page.getByText("Locked. Confirm to change these settings.")).toBeVisible();
  });
});

// Model lists and prices (#138): read-only for a super admin, editable for a developer. Nothing is saved here.
test.describe("super admin and provider models", () => {
  test.use({ storageState: STORAGE_STATE.owner });

  test("reads the Anthropic models with efforts and prices, and cannot edit a price", async ({ page }) => {
    await page.goto("/admin/ai/providers/anthropic");
    await expect(page.getByRole("heading", { name: "Anthropic (Claude) models", level: 1 })).toBeVisible();
    await expect(page.getByRole("table", { name: "Models of this provider with their status, efforts and prices" }).getByRole("row", { name: /Claude Opus 5\.6/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Edit price" })).toHaveCount(0);
  });

  test("an unknown provider id is not found", async ({ page }) => {
    await expectAdminNotFound(page, "/admin/ai/providers/not-a-provider");
  });
});

test.describe("developer and provider models", () => {
  test.use({ storageState: STORAGE_STATE.developer });

  test("sees the Edit price control on the models page", async ({ page }) => {
    await page.goto("/admin/ai/providers/anthropic");
    await expect(page.getByRole("table", { name: "Models of this provider with their status, efforts and prices" }).getByRole("row", { name: /Claude Opus 5\.6/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Edit price" }).first()).toBeVisible();
  });
});

// The developer fixture gets a passkey for this test and loses it again at the end.
test.describe("developer with an authenticator app and a passkey", () => {
  test.use({ storageState: STORAGE_STATE.developer });

  test("a passkey without a fingerprint, face or PIN is refused, a code still works after it, and a verified passkey unlocks", async ({ page }) => {
    test.slow();
    const secret = process.env.E2E_TOTP_SECRET;
    test.skip(!secret, "needs the run's authenticator secret");
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("WebAuthn.enable");
    const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
      options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
    });
    const name = `E2E unlock ${Date.now().toString(36)}`;
    const item = page.getByRole("listitem").filter({ hasText: name });
    await page.goto("/admin/account");
    await page.getByLabel("Name (optional)", { exact: true }).fill(name);
    await page.getByRole("button", { name: "Add a passkey", exact: true }).click();
    await expect(item).toBeVisible({ timeout: 15_000 });
    try {
      await page.goto("/admin/ai");
      const unlock = page.getByRole("button", { name: "Unlock with a check" });
      const passkey = page.getByRole("button", { name: "Use a passkey" });
      const timer = page.getByRole("timer");

      await cdp.send("WebAuthn.setUserVerified", { authenticatorId, isUserVerified: false });
      await unlock.click();
      await passkey.click();
      await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible({ timeout: 15_000 });
      await expect(timer).toHaveCount(0);

      // The started passkey ended any earlier code ticket: the code form must fetch a new one.
      await expect(passkey).toBeEnabled();
      await page.getByLabel("Authenticator code").fill(totpAt(secret!, Date.now() + 30_000));
      await expect(timer).toBeVisible();
      await page.getByRole("button", { name: "Lock now" }).click();

      await cdp.send("WebAuthn.setUserVerified", { authenticatorId, isUserVerified: true });
      await unlock.click();
      await passkey.click();
      await expect(timer).toBeVisible({ timeout: 15_000 });
      // The window is stored on the server, not only shown.
      await page.reload();
      await expect(timer).toBeVisible();
      await page.getByRole("button", { name: "Lock now" }).click();
      await expect(unlock).toBeVisible();
    } finally {
      await page.goto("/admin/account");
      await item.locator("summary").click();
      await item.getByLabel("Your password", { exact: true }).fill(process.env.E2E_PASSWORD ?? "");
      await item.getByRole("button", { name: "Remove", exact: true }).click();
      await expect(item).toHaveCount(0);
    }
  });
});

test.describe("manager", () => {
  test.use({ storageState: STORAGE_STATE.manager });

  test("sees only Chatbot in the AI group; the overview and Blog writer are not found", async ({ page }) => {
    await expectAdminNotFound(page, "/admin/ai");
    await page.goto("/admin/chatbot");
    await expect(page.locator('a[href="/admin/chatbot"]').first()).toBeVisible();
    await expect(page.locator('a[href="/admin/ai"]')).toHaveCount(0);
    await expect(page.locator('a[href="/admin/ai/blog"]')).toHaveCount(0);
    await expectAdminNotFound(page, "/admin/ai/activity");
    await expectAdminNotFound(page, "/admin/ai/providers");
    await expectAdminNotFound(page, "/admin/ai/blog");
  });
});

test.describe("editor", () => {
  test.use({ storageState: STORAGE_STATE.editor });

  test("sees nothing new: no AI group and the overview is not found", async ({ page }) => {
    await expectAdminNotFound(page, "/admin/ai");
    await expectAdminNotFound(page, "/admin/ai/activity");
    await expectAdminNotFound(page, "/admin/ai/providers");
    await expectAdminNotFound(page, "/admin/ai/blog");
    await expectAdminNotFound(page, "/admin/chatbot/settings");
    await page.goto("/admin/blog");
    await expect(page.locator('a[href="/admin/chatbot"]')).toHaveCount(0);
    await expect(page.locator('a[href="/admin/ai"]')).toHaveCount(0);
  });
});

// Saved provider credentials (#136). Voyage is the search provider: saving it sends no request (its
// check is "not checked"), so the test server needs no outside access. The key below is a fake string.
const FAKE_VOYAGE_KEY = "voy-e2e-FAKE-key-WXYZ-0001";
const HINT = "0001";

test.describe.configure({ mode: "serial" });

test.describe("developer and saved credentials", () => {
  test.use({ storageState: STORAGE_STATE.developer });

  test("a developer saves, reveals and removes a fake Voyage credential", async ({ page }) => {
    const secret = process.env.E2E_TOTP_SECRET;
    test.skip(!secret, "needs the run's authenticator secret");
    page.on("dialog", (dialog) => void dialog.accept());
    await page.goto("/admin/ai");
    // The window may already be open from the passkey test above.
    const unlock = page.getByRole("button", { name: "Unlock with a check" });
    if (await unlock.isVisible()) {
      await unlock.click();
      await page.getByLabel("Authenticator code").fill(totpAt(secret!, Date.now() + 30_000));
    }
    await expect(page.getByRole("timer")).toBeVisible();

    await page.goto("/admin/ai/providers");
    const search = page.locator('section[aria-labelledby="search-list"]');
    await search.getByText("Credential", { exact: true }).click();
    await search.getByLabel("API key", { exact: true }).fill(FAKE_VOYAGE_KEY);
    await search.getByRole("button", { name: "Save credential" }).click();
    await expect(search.getByText("Saved. Not checked: this provider has no free check here.")).toBeVisible();

    await search.getByRole("button", { name: "Reveal API key" }).click();
    await expect(search.getByText(FAKE_VOYAGE_KEY, { exact: true })).toBeVisible();
  });
});

// Ticket #151: a Claude subscription token is refused for the second Claude key, with the reason, and nothing is saved.
// The token is a fake string that starts with the subscription prefix; the refusal happens before any request.
test.describe("developer and a refused Claude subscription token", () => {
  test.use({ storageState: STORAGE_STATE.developer });

  test("the second Claude key refuses a subscription token with the reason, and saves nothing", async ({ page }) => {
    const secret = process.env.E2E_TOTP_SECRET;
    test.skip(!secret, "needs the run's authenticator secret");
    await page.goto("/admin/ai");
    // The window may already be open from the earlier tests in this file.
    const unlock = page.getByRole("button", { name: "Unlock with a check" });
    if (await unlock.isVisible()) {
      await unlock.click();
      await page.getByRole("textbox", { name: "Authenticator code" }).fill(totpAt(secret!, Date.now() + 30_000));
    }
    await expect(page.getByRole("timer")).toBeVisible();

    await page.goto("/admin/ai/providers");
    await page.getByText(/^Not configured \(\d+\)$/).click();
    const row = page.getByRole("listitem").filter({ has: page.getByRole("switch", { name: "Claude (second key)", exact: true }) });
    await row.getByText("Credential", { exact: true }).click();
    await row.getByLabel("API key", { exact: true }).fill("sk-ant-oat01-E2E-FAKE-subscription-token");
    await row.getByRole("button", { name: "Save credential" }).click();
    await expect(row.getByText("Subscription tokens are for Claude's own apps. Use an API key from the Claude Console.")).toBeVisible();
    await expect(row.getByText("Credential: Not configured")).toBeVisible();
  });
});

test.describe("super admin and saved credentials", () => {
  test.use({ storageState: STORAGE_STATE.owner });

  test("a super admin sees that a credential is configured, never a hint, a value or a reveal", async ({ page }) => {
    await page.goto("/admin/ai/providers");
    const search = page.locator('section[aria-labelledby="search-list"]');
    await search.getByText("Credential", { exact: true }).click();
    await expect(search.getByText("Blocked until a developer allows it")).toBeVisible();
    await expect(search.getByText("Credential: Saved on this site")).toBeVisible();
    await expect(search.getByRole("button", { name: /Reveal|Copy/ })).toHaveCount(0);
    const html = await page.content();
    expect(html).not.toContain(FAKE_VOYAGE_KEY);
    expect(html).not.toContain(`…${HINT}`);
    expect(html).not.toContain(`WXYZ-${HINT}`);
  });
});

// Runs after the super admin check above (serial file): the saved credential is still there until now.
test.describe("developer removes the saved credential", () => {
  test.use({ storageState: STORAGE_STATE.developer });

  test("removing needs the provider's name typed, and then nothing is saved for Voyage", async ({ page }) => {
    page.on("dialog", (dialog) => void dialog.accept());
    await page.goto("/admin/ai/providers");
    const search = page.locator('section[aria-labelledby="search-list"]');
    await search.getByText("Credential", { exact: true }).click();
    const remove = search.getByRole("button", { name: "Remove saved credential" });
    await expect(remove).toBeDisabled();
    await search.getByLabel("Provider name", { exact: true }).fill("Voyage");
    await expect(remove).toBeEnabled();
    await remove.click();
    await expect(search.getByText("Credential: Not configured")).toBeVisible();
  });
});

// Key rotation (#137). The run sets a fake AI_CREDENTIALS_KEY_PREVIOUS, and the fixtures seal one saved credential
// (Mistral) with it, so Re-encrypt has exactly one row to reseal. Other saved credentials use the current key.
test.describe("developer and key rotation", () => {
  test.use({ storageState: STORAGE_STATE.developer });

  test("Re-encrypt reseals the one credential sealed with the previous key, then says the previous key can be removed", async ({ page }) => {
    const secret = process.env.E2E_TOTP_SECRET;
    test.skip(!secret, "needs the run's authenticator secret");
    page.on("dialog", (dialog) => void dialog.accept());
    await page.goto("/admin/ai");
    // The window may already be open from an earlier test in this file.
    const unlock = page.getByRole("button", { name: "Unlock with a check" });
    if (await unlock.isVisible()) {
      await unlock.click();
      await page.getByLabel("Authenticator code").fill(totpAt(secret!, Date.now() + 30_000));
    }
    await expect(page.getByRole("timer")).toBeVisible();

    await page.goto("/admin/ai/providers");
    const rotation = page.locator('section[aria-labelledby="key-rotation"]');
    await expect(rotation.getByText("1 saved credential still uses the previous key.", { exact: false })).toBeVisible();
    await rotation.getByRole("button", { name: "Re-encrypt saved credentials" }).click();
    await expect(rotation.getByRole("status")).toContainText("Resealed 1.");
    await expect(rotation.getByText("The previous key can be removed")).toBeVisible();
  });
});

test.describe("super admin and key rotation", () => {
  test.use({ storageState: STORAGE_STATE.owner });

  test("Overview shows no unreadable-credential error when every saved set opens", async ({ page }) => {
    await page.goto("/admin/ai");
    await expect(page.getByRole("heading", { name: "AI overview", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Saved credentials that cannot be opened", exact: true })).toHaveCount(0);
  });
});

// Prompt training per provider (ticket #139). The
// test leaves Gemini's answer as it found it ("Not decided").
test.describe("developer sets prompt training for one provider", () => {
  test.use({ storageState: STORAGE_STATE.developer });

  test("blocks prompt training, sees it after a reload, then returns it to Not decided", async ({ page }) => {
    const secret = process.env.E2E_TOTP_SECRET;
    test.skip(!secret, "needs the run's authenticator secret");
    await page.goto("/admin/ai");
    const unlock = page.getByRole("button", { name: "Unlock with a check" });
    if (await unlock.isVisible()) {
      await unlock.click();
      await page.getByLabel("Authenticator code").fill(totpAt(secret!, Date.now() + 30_000));
    }
    await expect(page.getByRole("timer")).toBeVisible();

    await page.goto("/admin/ai/providers/gemini");
    const training = page.getByLabel("Prompt training", { exact: true });
    await expect(training).toHaveValue("environment");

    page.once("dialog", (dialog) => void dialog.accept());
    await training.selectOption("blocked");
    await expect(page.getByText("Prompt training saved.")).toBeVisible();

    await page.reload();
    await expect(page.getByLabel("Prompt training", { exact: true })).toHaveValue("blocked");
    await expect(page.getByText("Blocked: chat does not send messages to it.", { exact: false })).toBeVisible();

    // Back to Not decided: the saved answer is removed.
    page.once("dialog", (dialog) => void dialog.accept());
    await page.getByLabel("Prompt training", { exact: true }).selectOption("environment");
    await expect(page.getByText("Prompt training saved.")).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Prompt training", { exact: true })).toHaveValue("environment");
  });
});

test.describe("super admin sees prompt training but cannot change it", () => {
  test.use({ storageState: STORAGE_STATE.owner });

  test("both answers are visible and the controls are disabled", async ({ page }) => {
    await page.goto("/admin/ai/providers/gemini");
    await expect(page.getByLabel("Paid use", { exact: true })).toBeDisabled();
    await expect(page.getByLabel("Prompt training", { exact: true })).toBeDisabled();
    await expect(page.getByLabel("Prompt training", { exact: true })).toHaveValue("environment");
  });
});

test.describe("usage limits (#142)", () => {
  test.use({ storageState: STORAGE_STATE.owner });

  // A model's limit needs no MFA window, only a confirmation. Saving the same limit again changes nothing, so a run that fails midway can be repeated.
  test("a super admin sets a model's daily request limit and removes it again", async ({ page }) => {
    await page.goto("/admin/ai/providers/gemini");
    const row = page.getByRole("table", { name: "Usage limits of each model of this provider" }).getByRole("row", { name: /gemini-2\.5-flash/ });
    await row.getByRole("button", { name: /Edit limits for/ }).click();
    await row.getByRole("group", { name: "Daily limit" }).getByLabel("Requests", { exact: true }).fill("1000");
    page.once("dialog", (dialog) => dialog.accept());
    await row.getByRole("button", { name: "Save limits" }).click();
    await expect(row).toContainText("Daily 1,000 requests");

    await row.getByRole("button", { name: /Edit limits for/ }).click();
    await row.getByRole("group", { name: "Daily limit" }).getByLabel("Requests", { exact: true }).fill("");
    page.once("dialog", (dialog) => dialog.accept());
    await row.getByRole("button", { name: "Save limits" }).click();
    await expect(row).toContainText("No limit");
  });

  test("a cost limit on a model without a known price is disabled and points to the token limit", async ({ page }) => {
    await page.goto("/admin/ai/providers/openai");
    const row = page.getByRole("table", { name: "Usage limits of each model of this provider" }).getByRole("row", { name: /gpt-5-mini/ });
    await row.getByRole("button", { name: /Edit limits for/ }).click();
    const cost = row.getByLabel("Estimated cost, $", { exact: false }).first();
    await expect(cost).toBeDisabled();
    await expect(row.getByText("Use a token limit instead.").first()).toBeVisible();
  });
});
