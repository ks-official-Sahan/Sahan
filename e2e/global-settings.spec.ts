import { STORAGE_STATE, waitForHydration } from "./helpers";
import { expect, test, type Page } from "./test";

// Global settings change the live site for every visitor, so this file runs
// alone (single worker, after the main suite) and every change is restored in
// a finally block, even when an assertion fails.

test.use({ storageState: STORAGE_STATE.owner });
test.describe.configure({ mode: "serial" });

const toast = (page: Page, text: string | RegExp) =>
  expect(page.getByRole("region", { name: "Notifications" }).getByText(text)).toBeVisible({ timeout: 15_000 });

/** A signed-out visitor: no storage, so the public site answers as it does to anyone. */
const visitor = { storageState: { cookies: [], origins: [] } };

/** The form that holds the field with this label, so its own Save button is used. */
const formWith = (page: Page, label: string) => page.locator("form").filter({ has: page.getByLabel(label, { exact: true }) });

async function openSettings(page: Page) {
  await page.goto("/admin/settings");
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
}

async function openChatbotSettings(page: Page) {
  await page.goto("/admin/chatbot/settings");
  await expect(page.getByRole("heading", { name: "Chatbot settings", level: 1 })).toBeVisible();
}

const CHATBOT_SWITCH = "Show the chatbot widget on the public site";

test("maintenance mode: visitors get the maintenance page, the admin keeps working, and turning it off restores the site", async ({ page, browser }) => {
  await openSettings(page);
  const enabledBox = page.getByLabel("Put the public site into maintenance mode");
  const reasonBox = page.getByLabel("Message shown to visitors", { exact: true });
  const originalEnabled = await enabledBox.isChecked();
  const originalReason = await reasonBox.inputValue();
  const save = formWith(page, "Message shown to visitors").getByRole("button", { name: "Save maintenance mode", exact: true });
  const message = "E2E maintenance window";

  try {
    await enabledBox.check();
    await reasonBox.fill(message);
    await save.click();
    await toast(page, "Maintenance mode is on.");

    const anon = await browser.newContext(visitor);
    try {
      const visitorPage = await anon.newPage();
      const response = await visitorPage.goto("/");
      // The proxy answers 503 with Retry-After so crawlers back off instead of indexing the placeholder.
      expect(response?.status()).toBe(503);
      expect(response?.headers()["retry-after"]).toMatch(/^\d+$/);
      await expect(visitorPage.getByRole("heading", { name: "Maintenance in Progress" })).toBeVisible();
      await expect(visitorPage.getByText(message)).toBeVisible();
    } finally {
      await anon.close();
    }

    // /admin is exempt from maintenance, so the owner keeps working during it.
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/admin/);
    await expect(page.getByRole("heading", { name: "Maintenance in Progress" })).toHaveCount(0);
  } finally {
    await openSettings(page);
    await enabledBox.setChecked(originalEnabled);
    await reasonBox.fill(originalReason);
    await formWith(page, "Message shown to visitors").getByRole("button", { name: "Save maintenance mode", exact: true }).click();
    await toast(page, originalEnabled ? "Maintenance mode is on." : "Maintenance mode is off.");

    if (!originalEnabled) {
      const anon = await browser.newContext(visitor);
      try {
        const response = await (await anon.newPage()).goto("/");
        expect(response?.status()).toBe(200);
      } finally {
        await anon.close();
      }
    }
  }
});

test("the owner (SUPER_ADMIN) can switch the chatbot on Chatbot settings, which needs manageChatbotTraining", async ({ page }) => {
  await openChatbotSettings(page);
  await expect(page.getByLabel(CHATBOT_SWITCH, { exact: true })).toBeEnabled();
  await openSettings(page);
  await expect(page.getByLabel('Enable "read more" expansion on long content', { exact: true })).toBeEnabled();
  await expect(page.getByLabel(CHATBOT_SWITCH, { exact: true })).toHaveCount(0);
});

test.describe("features as the developer", () => {
  // DEVELOPER and SUPER_ADMIN hold manageChatbotTraining, which the chatbot switch needs.
  test.use({ storageState: STORAGE_STATE.developer });

  test("the read-more flag saves and restores", async ({ page }) => {
    await openSettings(page);
    const readMore = page.getByLabel('Enable "read more" expansion on long content', { exact: true });
    const originalReadMore = await readMore.isChecked();
    const save = formWith(page, 'Enable "read more" expansion on long content').getByRole("button", { name: "Save feature flags", exact: true });

    try {
      await readMore.setChecked(!originalReadMore);
      await save.click();
      await toast(page, "Feature flags updated.");
    } finally {
      await openSettings(page);
      await readMore.setChecked(originalReadMore);
      await formWith(page, 'Enable "read more" expansion on long content').getByRole("button", { name: "Save feature flags", exact: true }).click();
      await toast(page, "Feature flags updated.");
    }
  });

  test("the chatbot switch saves and restores, and the public site follows it", async ({ page, browser }) => {
    await openChatbotSettings(page);
    const chatbot = page.getByLabel(CHATBOT_SWITCH, { exact: true });
    const originalChatbot = await chatbot.isChecked();
    const save = () => formWith(page, CHATBOT_SWITCH).getByRole("button", { name: "Save switch", exact: true });

    try {
      // Off is the observable case: the chat launcher only renders when the switch is on and AI is configured.
      await chatbot.uncheck();
      page.once("dialog", (dialog) => void dialog.accept());
      await save().click();
      await toast(page, "Chatbot switched off.");

      const anon = await browser.newContext(visitor);
      try {
        const visitorPage = await anon.newPage();
        await visitorPage.goto("/");
        await expect(visitorPage.getByRole("button", { name: "Open chat" })).toHaveCount(0);
      } finally {
        await anon.close();
      }
    } finally {
      await openChatbotSettings(page);
      await page.getByLabel(CHATBOT_SWITCH, { exact: true }).setChecked(originalChatbot);
      page.once("dialog", (dialog) => void dialog.accept());
      await formWith(page, CHATBOT_SWITCH).getByRole("button", { name: "Save switch", exact: true }).click();
      await toast(page, `Chatbot switched ${originalChatbot ? "on" : "off"}.`);
    }
  });
});

// A limit of 0 means the AI is never asked, so this calls no provider.
test("at the chatbot's daily limit a visitor sees contact options, and Overview shows the count against the limit", async ({ page, browser }) => {
  const LIMIT = "AI replies a day";
  const saveLimit = async (value: string) => {
    await page.getByLabel(LIMIT, { exact: true }).fill(value);
    await formWith(page, LIMIT).getByRole("button", { name: "Save chatbot", exact: true }).click();
  };
  const saveSwitch = async (on: boolean) => {
    await page.getByLabel(CHATBOT_SWITCH, { exact: true }).setChecked(on);
    page.once("dialog", (dialog) => void dialog.accept());
    await formWith(page, CHATBOT_SWITCH).getByRole("button", { name: "Save switch", exact: true }).click();
    await toast(page, `Chatbot switched ${on ? "on" : "off"}.`);
  };

  await openChatbotSettings(page);
  const originalLimit = await page.getByLabel(LIMIT, { exact: true }).inputValue();
  const originalSwitch = await page.getByLabel(CHATBOT_SWITCH, { exact: true }).isChecked();

  try {
    await saveLimit("");
    await expect(formWith(page, LIMIT).getByText("Enter a whole number.")).toBeVisible();
    await saveLimit("0");
    await toast(page, "Chatbot configuration updated.");
    await openChatbotSettings(page);
    await expect(page.getByLabel(LIMIT, { exact: true })).toHaveValue("0");
    await saveSwitch(true);

    await page.goto("/admin/ai");
    await expect(page.getByRole("region", { name: "Chatbot replies today" })).toContainText(/\d+ of 0/);

    const anon = await browser.newContext(visitor);
    try {
      const visitorPage = await anon.newPage();
      await visitorPage.goto("/");
      await visitorPage.getByRole("button", { name: "Open chat" }).click();
      const chat = visitorPage.getByRole("dialog", { name: "Chat" });
      await chat.getByLabel("Message", { exact: true }).fill("Hello");
      await chat.getByRole("button", { name: "Send message" }).click();
      const options = chat.getByRole("list", { name: "Contact options" });
      await expect(options.getByRole("link")).toHaveCount(3);
      await expect(chat.getByRole("form", { name: "Contact Sahan" })).toBeVisible();
    } finally {
      await anon.close();
    }
  } finally {
    await openChatbotSettings(page);
    await saveLimit(originalLimit);
    await toast(page, "Chatbot configuration updated.");
    await openChatbotSettings(page);
    await saveSwitch(originalSwitch);
  }
});

test("email routing saves the provider order and validates override emails", async ({ page }) => {
  await openSettings(page);
  const primary = page.getByLabel("Primary provider", { exact: true });
  const secondary = page.getByLabel("Secondary provider", { exact: true });
  const inbox = page.getByLabel("Inbox email (optional override)", { exact: true });
  const originalPrimary = await primary.inputValue();
  const originalSecondary = await secondary.inputValue();
  const originalInbox = await inbox.inputValue();
  const saveButton = () => formWith(page, "Inbox email (optional override)").getByRole("button", { name: "Save email routing", exact: true });

  try {
    await primary.selectOption("resend");
    await saveButton().click();
    await toast(page, "Email routing updated.");

    // A bad override is refused before anything is written, and the field is marked invalid.
    await inbox.fill("not-an-email");
    await saveButton().click();
    await expect(page.locator('form p[role="alert"]')).toContainText("Could not save email routing.");
    await expect(inbox).toHaveAttribute("aria-invalid", "true");
  } finally {
    // Reload drops the rejected typed value; nothing invalid was ever stored.
    await openSettings(page);
    await primary.selectOption(originalPrimary);
    await secondary.selectOption(originalSecondary);
    await expect(inbox).toHaveValue(originalInbox);
    await saveButton().click();
    await toast(page, "Email routing updated.");
  }
});

test.describe("as the developer", () => {
  // Only DEVELOPER holds clearSystemCache (lib/auth/kit-config.ts).
  test.use({ storageState: STORAGE_STATE.developer });

  test("clear cache reports success", async ({ page, browser }) => {
    await openSettings(page);
    const clear = page.getByRole("button", { name: "Clear cache", exact: true });
    page.once("dialog", (dialog) => dialog.accept());
    await clear.click();
    await toast(page, "Cache cleared.");

    const anon = await browser.newContext(visitor);
    try {
      const response = await (await anon.newPage()).goto("/");
      expect(response?.status()).toBe(200);
    } finally {
      await anon.close();
    }
  });
});

// Each "Run now" form posts a hidden input named job, so the button is found by its job.
const runNow = (page: Page, job: string) =>
  page.locator("form").filter({ has: page.locator(`input[name="job"][value="${job}"]`) }).getByRole("button", { name: "Run now", exact: true });

const CRON_ROUTES = ["session-cleanup", "blog-publish", "sign-in-links", "audit-prune"] as const;

test("cron endpoints require the secret", async ({ request }) => {
  for (const route of CRON_ROUTES) {
    const path = `/api/cron/${route}`;
    expect((await request.get(path)).status()).toBe(401);
    expect((await request.get(path, { headers: { authorization: "Bearer wrong" } })).status()).toBe(401);
    // QStash calls with POST; the same secret check must guard it.
    expect((await request.post(path)).status()).toBe(401);
  }
});

test("cron endpoints accept the secret and return JSON", async ({ request }) => {
  const secret = process.env.CRON_SECRET;
  test.skip(!secret, "CRON_SECRET not set");
  const headers = { authorization: `Bearer ${secret}` };

  // Only the two jobs that touch no external provider and no retained rows run here.
  const cleanup = await request.get("/api/cron/session-cleanup", { headers });
  expect(cleanup.status()).toBe(200);
  expect(typeof (await cleanup.json()).deleted).toBe("number");

  const cleanupPost = await request.post("/api/cron/session-cleanup", { headers });
  expect(cleanupPost.status()).toBe(200);
  expect(typeof (await cleanupPost.json()).deleted).toBe("number");

  const publish = await request.get("/api/cron/blog-publish", { headers });
  expect(publish.status()).toBe(200);
  expect(typeof (await publish.json()).published).toBe("number");
});

/** A Date as a datetime-local value; the browser shares this machine's time zone. */
const localInput = (date: Date) => {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

// Global project: the blog-publish cron promotes every due post, not only this one.
test("a scheduled post stays private until due, then the cron publishes it", async ({ page, request }) => {
  test.setTimeout(180_000);
  const secret = process.env.CRON_SECRET;
  test.skip(!secret, "CRON_SECRET not set");
  const slug = `e2e-sched-${Date.now().toString(36)}`;
  const title = `E2E scheduled ${slug}`;
  const schedule = async (at: Date) => {
    await page.getByText("Schedule for later", { exact: true }).click();
    await page.locator("#post-publish-at").fill(localInput(at));
    await page.getByRole("button", { name: "Schedule", exact: true }).click();
    await toast(page, "Post scheduled.");
  };

  await page.goto("/admin/blog/new");
  await page.getByLabel("Post title").fill(title);
  await page.getByLabel("Slug", { exact: true }).fill(slug);
  await page.getByLabel("Category", { exact: true }).fill("E2E");
  await page.getByLabel("Post body").fill(Array.from({ length: 60 }, () => "Scheduled e2e notes.").join(" "));
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/blog\/(?!new$)[^/]+$/, { timeout: 30_000 });
  const editUrl = page.url();
  try {
    // Tomorrow: scheduled, still private, and the cron leaves it alone.
    await schedule(new Date(Date.now() + 24 * 60 * 60 * 1000));
    expect((await request.get(`/updates/${slug}`)).status()).toBe(404);
    expect((await request.get("/api/cron/blog-publish", { headers: { authorization: `Bearer ${secret}` } })).status()).toBe(200);
    expect((await request.get(`/updates/${slug}`)).status()).toBe(404);

    // Due a minute ago: the 15-minute monitors job promotes it, and the public page serves it.
    await page.goto(editUrl);
    await schedule(new Date(Date.now() - 60_000));
    const run = await request.get("/api/cron/monitors", { headers: { authorization: `Bearer ${secret}` } });
    expect(run.status()).toBe(200);
    await expect(async () => {
      const response = await request.get(`/updates/${slug}`);
      expect(response.status()).toBe(200);
      expect(await response.text()).toContain(title);
    }).toPass({ timeout: 30_000, intervals: [1_000, 2_000, 5_000] });
    await page.goto(`/admin/blog?q=${encodeURIComponent(title)}`);
    await expect(page.getByRole("row").filter({ hasText: title }).getByText("Published", { exact: true })).toBeVisible();
  } finally {
    await page.goto(`/admin/blog?q=${encodeURIComponent(title)}`);
    await page.getByLabel(`Select ${title}`).check();
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.getByRole("row").filter({ hasText: title })).toHaveCount(0);
  }
});

test("settings sections are reachable from the settings nav", async ({ page }) => {
  await openSettings(page);
  const links = page.getByRole("navigation", { name: "Settings sections" }).getByRole("link");
  const count = await links.count();
  expect(count).toBeGreaterThan(0);

  for (let index = 0; index < count; index++) {
    const link = links.nth(index);
    const id = (await link.getAttribute("href"))!.slice(1);
    await link.click();
    await expect(page).toHaveURL(new RegExp(`#${id}$`));
    await expect(page.locator(`#${id}-title`)).toBeInViewport();
  }

  // Focus is set on the first link directly: it is the element a single Tab from the page start reaches.
  await openSettings(page);
  const first = links.first();
  const firstId = (await first.getAttribute("href"))!.slice(1);
  await first.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(`#${firstId}-title`)).toBeInViewport();
});

test("the owner sees no cron controls (SUPER_ADMIN lacks manageCron)", async ({ page }) => {
  await openSettings(page);
  await expect(page.getByRole("button", { name: "Run now", exact: true })).toHaveCount(0);
});

test.describe("operations as the developer", () => {
  // manageCron and viewSecurityStatus are developer-only (lib/auth/kit-config.ts SUPER_ADMIN_EXCLUDED).
  test.use({ storageState: STORAGE_STATE.developer });

  test("cron jobs run on demand from settings", async ({ page }) => {
    await openSettings(page);

    await runNow(page, "blog-publish").click();
    await toast(page, /^blog-publish ran: \d+ row\(s\) affected\.$/);

    await runNow(page, "session-cleanup").click();
    await toast(page, /^session-cleanup ran: \d+ row\(s\) affected\.$/);

    // sign-in-links emails real links and audit-prune deletes rows past retention; neither runs against the shared fixtures.

    await page.goto("/admin/audit?action=cron.ran");
    await expect(page.getByText("cron.ran", { exact: true }).first()).toBeVisible();
  });

  test("integration health and SEO tools render without calling out", async ({ page }) => {
    await openSettings(page);

    // Rendered only: no Check, Ping or Regenerate button is clicked, since each one calls an external service.
    const seo = page.locator("#seo-tools");
    await expect(seo.getByRole("heading", { name: "SEO tools", exact: true })).toBeVisible();
    await expect(seo.getByRole("button", { name: "Regenerate llms.txt", exact: true })).toBeVisible();
    await expect(seo.getByRole("button", { name: "Regenerate sitemap", exact: true })).toBeVisible();
    await expect(seo.getByRole("button", { name: "Ping IndexNow", exact: true })).toBeVisible();

    // The health panel streams in behind a Suspense skeleton, so wait for its first group.
    const integrations = page.locator("#integrations");
    await expect(page.locator("#integrations-title")).toBeVisible();
    await expect(integrations.locator("h3").first()).toBeVisible({ timeout: 30_000 });
    await expect(integrations.locator("ul li").first()).toBeVisible();
  });
});

test("hiding a repo in the GitHub feed settings removes it from the public /about section", async ({ page, browser }) => {
  const anon = await browser.newContext(visitor);
  const firstPublicRepo = async () => {
    const visitorPage = await anon.newPage();
    await visitorPage.goto("/about");
    const cards = visitorPage.locator("#github ul a[href^='https://github.com/']");
    const names = await cards.locator("span.font-semibold").allTextContents();
    await visitorPage.close();
    return names;
  };

  try {
    const before = await firstPublicRepo();
    test.skip(before.length === 0, "GitHub section not rendered (GitHub unreachable from this environment)");
    const target = before[0];

    await page.goto("/admin/api-clients");
    await waitForHydration(page);
    // One switch per repo: off takes a public repo out of the feed.
    const show = page.getByLabel(`Show ${target} in the feed`, { exact: true });
    const save = page.getByRole("button", { name: "Save feed settings" });
    try {
      await show.uncheck();
      await save.click();
      await toast(page, "GitHub feed saved.");
      await expect.poll(firstPublicRepo, { timeout: 15_000 }).not.toContain(target);
    } finally {
      await page.goto("/admin/api-clients");
      await waitForHydration(page);
      await show.check();
      await save.click();
      await toast(page, "GitHub feed saved.");
    }
    await expect.poll(firstPublicRepo, { timeout: 15_000 }).toContain(target);
  } finally {
    await anon.close();
  }
});

test("the chatbot's code is not loaded on a page where it is off", async ({ page, browser }) => {
  const saveChatbot = async (shown: boolean, questions: string) => {
    await openChatbotSettings(page);
    await waitForHydration(page, 'textarea[name="greeting"]');
    await page.getByRole("checkbox", { name: "Contact", exact: true }).setChecked(shown);
    await page.getByLabel("Suggested questions", { exact: true }).fill(questions);
    await page.getByRole("button", { name: "Save chatbot", exact: true }).click();
    await toast(page, "Chatbot configuration updated.");
  };

  await openChatbotSettings(page);
  const originalShown = await page.getByRole("checkbox", { name: "Contact", exact: true }).isChecked();
  const originalQuestions = await page.getByLabel("Suggested questions", { exact: true }).inputValue();

  /** Opens a page as a visitor; says whether any script it loaded holds the widget. */
  const visit = async (path: string, check?: (visitorPage: Page) => Promise<void>) => {
    const context = await browser.newContext(visitor);
    try {
      // The form's Turnstile check keeps the network busy, so "networkidle" never comes on /contact.
      await context.route("https://challenges.cloudflare.com/**", (route) => route.abort());
      const visitorPage = await context.newPage();
      const scripts: Promise<string>[] = [];
      visitorPage.on("response", (response) => {
        if (response.request().resourceType() === "script") scripts.push(response.text().catch(() => ""));
      });
      await visitorPage.goto(path, { waitUntil: "networkidle" });
      await check?.(visitorPage);
      return (await Promise.all(scripts)).some((source) => source.includes("chat-widget-panel"));
    } finally {
      await context.close();
    }
  };

  try {
    await saveChatbot(false, "What do you build?");
    let available = false;
    const loadedOnAbout = await visit("/about", async (visitorPage) => {
      const launcher = visitorPage.getByRole("button", { name: "Open chat" });
      available = (await launcher.count()) > 0;
      if (!available) return;
      await launcher.click();
      await expect(visitorPage.getByRole("button", { name: "What do you build?" })).toBeVisible();
    });
    test.skip(!available, "The chatbot is not available here (switched off or no AI provider).");
    expect(loadedOnAbout).toBe(true);
    expect(await visit("/contact")).toBe(false);
  } finally {
    await saveChatbot(originalShown, originalQuestions);
  }
});
