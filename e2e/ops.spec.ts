// Operations screens: dashboard and ops pages render, webhooks, monitoring products,
// settings (chatbot greeting, maintenance read-only), backups, and editor denials.
import { createHmac } from "node:crypto";

import { expect, test, type Page } from "./test";

import { E2E_ROWS } from "./data";
import { acceptConfirm, expectAdminNotFound, STORAGE_STATE, waitForHydration } from "./helpers";

test.use({ storageState: STORAGE_STATE.owner });

function uniqueId() {
  return `e2e-${test.info().workerIndex}-${Date.now().toString(36)}`;
}

// An error boundary or crash page must never reach the owner.
async function expectNoErrorBoundary(page: Page) {
  await expect(page.getByText(/Something went wrong|Application error/)).toHaveCount(0);
}

test.describe("dashboard", () => {
  test("the dashboard renders its heading and widgets", async ({ page }) => {
    await page.goto("/admin");
    await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
    await expect(page.locator("main h2, main h3").first()).toBeVisible();
    await expectNoErrorBoundary(page);
  });
});

// Opens a native <details> by its summary text, without toggling it shut when it is already open.
async function openDetails(page: Page, summaryText: string) {
  const details = page.locator("details").filter({ has: page.getByText(summaryText, { exact: true }) }).first();
  if (!(await details.evaluate((el) => (el as HTMLDetailsElement).open))) {
    await details.locator("summary").click();
  }
  await expect(details.locator("form").first()).toBeVisible();
  return details;
}

const OPS_PAGES: Array<{ path: string; title: string; asHeading: boolean }> = [
  { path: "/admin/media", title: "Media overview", asHeading: true },
  { path: "/admin/media/library", title: "Library", asHeading: true },
  { path: "/admin/trash", title: "Trash", asHeading: true },
  { path: "/admin/settings", title: "Settings", asHeading: true },
  { path: "/admin/webhooks", title: "Webhooks", asHeading: true },
  { path: "/admin/api-clients", title: "API clients", asHeading: true },
  { path: "/admin/monitoring", title: "Monitoring", asHeading: true },
  { path: "/admin/backups", title: "Backups", asHeading: true },
  { path: "/admin/emails", title: "Emails", asHeading: true },
  { path: "/admin/sessions", title: "Sessions", asHeading: true },
];

for (const { path, title, asHeading } of OPS_PAGES) {
  test(`${path} renders its title and no error boundary`, async ({ page }) => {
    await page.goto(path);
    const heading = asHeading
      ? page.getByRole("heading", { level: 1, name: title, exact: true })
      : page.getByText(title, { exact: true }).first();
    await expect(heading).toBeVisible();
    await expectNoErrorBoundary(page);
  });
}

test.describe("emails", () => {
  test("clicking anywhere on a row opens that email, and its link still works from the keyboard", async ({ page }) => {
    await page.goto("/admin/emails");
    const row = page.getByRole("row").filter({ hasText: "E2E delivery" }).first();
    // The subject cell holds no link: the row itself is the target.
    await row.getByText("E2E delivery").click();
    await expect(page).toHaveURL(/\/admin\/emails\/[^/]+$/);
    await expect(page.getByRole("heading", { name: "Providers tried" })).toBeVisible();

    await page.goto("/admin/emails");
    await row.getByRole("link").first().focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/admin\/emails\/[^/]+$/);
  });
});

test.describe("webhooks", () => {
  test("an endpoint can be added, toggled and deleted", async ({ page }) => {
    const id = uniqueId();
    const url = `https://example.invalid/${id}`;

    await page.goto("/admin/webhooks");
    await openDetails(page, "Add an endpoint");
    await page.getByLabel("Endpoint URL").fill(url);
    await page.getByRole("button", { name: "Add endpoint" }).click();
    await expect(
      page.getByText("Endpoint added. Copy its signing secret now: it is not shown again.")
    ).toBeVisible();

    const row = page.getByRole("listitem").filter({ hasText: url });
    await expect(row).toBeVisible();

    // Toggle; "Send test" and "Retry" are never clicked (they call the external URL).
    await row.getByRole("button", { name: "Turn off" }).click();
    await expect(page.getByText(/Endpoint turned (off|on)/).first()).toBeVisible();
    await expect(row.getByRole("button", { name: "Turn on" })).toBeVisible();
    await row.getByRole("button", { name: "Turn on" }).click();
    await expect(page.getByText("Endpoint turned on.")).toBeVisible();

    // Delete uses window.confirm.
    // The row's ActionForm unmounts when the endpoint goes, so its toast is not asserted here.
    await row.getByRole("button", { name: "Delete", exact: true }).click();
    await acceptConfirm(page);
    await expect(page.getByRole("listitem").filter({ hasText: url })).toHaveCount(0);
  });
});

// Signs like a calling site would (docs/headless-api.md): HMAC-SHA256 over `${t}.GET\n<path>\n<query>`.
function signedFeedHeaders(keyId: string, secret: string, ageSeconds = 0) {
  const t = Math.floor(Date.now() / 1000) - ageSeconds;
  const v1 = createHmac("sha256", secret).update(`${t}.GET\n/api/github/v1\n`).digest("hex");
  return { "X-Sahan-Key": keyId, "X-Sahan-Signature": `t=${t},v1=${v1}` };
}

test.describe("API clients", () => {
  test("a client is created, signs a feed request, and is refused once revoked", async ({ page }) => {
    const name = `E2E client ${uniqueId()}`;

    await page.goto("/admin/api-clients");
    await waitForHydration(page);
    await page.getByRole("button", { name: "New client" }).click();
    const createSheet = page.getByRole("dialog", { name: "New API client" });
    await createSheet.getByLabel("Name", { exact: true }).fill(name);
    await createSheet.getByRole("button", { name: "Create client" }).click();
    await expect(page.getByText(/Client added\. Key id: ak_/).first()).toBeVisible();
    const secret = await createSheet.getByLabel("Secret", { exact: true }).inputValue();
    expect(secret).toMatch(/^ask_/);
    // The key id is shown beside the new secret, and on the client's card.
    await expect(createSheet.getByText("The calling site needs both of these.")).toBeVisible();
    const keyId = (await page.getByText(/Client added\. Key id: ak_/).first().textContent())?.match(/ak_[A-Za-z0-9_-]+/)?.[0] ?? "";
    expect(keyId).toMatch(/^ak_/);
    await page.keyboard.press("Escape");
    await expect(createSheet).toBeHidden();

    const row = page.getByRole("listitem").filter({ hasText: name });
    await expect(row.getByText(keyId, { exact: true })).toBeVisible();

    // Signed: past auth. 200 with GitHub reachable, 503 without; never 401.
    const signed = await page.request.get("/api/github/v1", { headers: signedFeedHeaders(keyId, secret) });
    expect([200, 503]).toContain(signed.status());
    expect(signed.headers()["cache-control"]).toContain("no-store");

    // A wrong secret for a real key is refused like any other failure.
    const forged = await page.request.get("/api/github/v1", { headers: signedFeedHeaders(keyId, `${secret}x`) });
    expect(forged.status()).toBe(401);

    // A correctly signed request older than the 5-minute window is a replay.
    const replayed = await page.request.get("/api/github/v1", { headers: signedFeedHeaders(keyId, secret, 600) });
    expect(replayed.status()).toBe(401);

    // The secret is shown once: closing the sheet drops it, and reopening shows an empty form.
    await page.getByRole("button", { name: "New client" }).click();
    await expect(createSheet.getByLabel("Secret", { exact: true })).toHaveCount(0);
    await page.keyboard.press("Escape");

    // Usage: the one signed request that got past the signature is counted; the two refused ones are not.
    // A new client follows the site's choices and carries no packages until it is configured.
    await expect(row.getByText("Site repository choices · npm hidden")).toBeVisible();
    await row.getByRole("link", { name, exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/api-clients\/[^/]+$/);
    await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
    await expect(page.getByRole("heading", { name: "GitHub feed", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "npm packages", exact: true })).toBeVisible();
    await expect(page.getByLabel("Key id", { exact: true }).and(page.locator(":visible"))).toHaveValue(keyId);
    const today = page.locator("dl > div:visible").filter({ hasText: "Today (UTC)" });
    await expect
      .poll(
        async () => {
          await page.reload();
          return (await today.locator("dd").first().textContent())?.trim();
        },
        { timeout: 15_000 }
      )
      .toBe("1");
    await expect(page.getByRole("heading", { name: "History" })).toBeVisible();
    await expect(page.getByText("Created", { exact: true }).and(page.locator(":visible"))).toBeVisible();

    // Rotation with an overlap: the new secret works, and the old one keeps working until the overlap is ended.
    const visible = page.locator(":visible");
    await waitForHydration(page);
    await page.getByRole("button", { name: "Rotate secret" }).and(visible).click();
    const rotateSheet = page.getByRole("dialog", { name: `Rotate the secret for ${name}` });
    // Keeping the old secret for 24 hours is the default; stopping it now is the leaked-secret choice.
    await expect(rotateSheet.getByLabel("Keep the current secret for 24 hours")).toBeChecked();
    await rotateSheet.getByRole("button", { name: "Rotate secret" }).click();
    const rotated = rotateSheet.getByLabel("Secret", { exact: true });
    await expect(rotated).toBeVisible();
    const newSecret = await rotated.inputValue();
    expect(newSecret).not.toBe(secret);
    await page.keyboard.press("Escape");
    await expect(page.getByText(/Previous secret works until/).and(visible)).toBeVisible();
    for (const valid of [newSecret, secret]) {
      const answer = await page.request.get("/api/github/v1", { headers: signedFeedHeaders(keyId, valid) });
      expect([200, 503]).toContain(answer.status());
    }
    await page.getByRole("button", { name: "Stop previous secret now" }).and(visible).click();
    await acceptConfirm(page);
    await expect(page.getByText(/Previous secret works until/).and(visible)).toHaveCount(0);
    expect((await page.request.get("/api/github/v1", { headers: signedFeedHeaders(keyId, secret) })).status()).toBe(401);
    expect([200, 503]).toContain((await page.request.get("/api/github/v1", { headers: signedFeedHeaders(keyId, newSecret) })).status());

    // Revoke lives on the client's page, and lands back on the list without it.
    await page.getByRole("button", { name: "Revoke", exact: true }).and(visible).click();
    await acceptConfirm(page);
    await expect(page).toHaveURL(/\/admin\/api-clients$/);
    await expect(page.getByRole("listitem").filter({ hasText: name })).toHaveCount(0);

    // newSecret worked a moment ago, so this proves the revoke and not the earlier rotation.
    const revoked = await page.request.get("/api/github/v1", { headers: signedFeedHeaders(keyId, newSecret) });
    expect(revoked.status()).toBe(401);
  });
});

test.describe("monitoring", () => {
  test("a product can be created and deleted", async ({ page }) => {
    const id = uniqueId();
    const name = `E2E product ${id}`;

    await page.goto("/admin/monitoring");
    // The create form opens in a Sheet over the page, not inline in the grid.
    await waitForHydration(page, 'button[aria-haspopup="dialog"]');
    await page.getByRole("button", { name: "New product" }).click();
    const sheet = page.getByRole("dialog", { name: "New product" });
    await expect(sheet).toBeVisible();
    await sheet.getByLabel("Name", { exact: true }).fill(name);
    // Slug left empty: one is made from the name.
    await sheet.getByRole("button", { name: "Create product" }).click();
    await expect(page.getByText("Product created.")).toBeVisible();
    // The Sheet closes after a successful save.
    await expect(sheet).toBeHidden();
    await expect(page.getByText(`e2e-product-${id}`.toLowerCase(), { exact: false }).first()).toBeVisible();

    // The dashboard card links to the Product's own page, where its Monitors are managed.
    await page.getByRole("link", { name, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
    await waitForHydration(page);
    await expect(page).toHaveURL(/\/admin\/monitoring\/[^/?#]+$/);

    // A new Monitor gets its first Check on creation, and its form closes too.
    const add = page.locator("details").filter({ has: page.getByText("Add monitor", { exact: true }) }).first();
    await add.locator("summary").click();
    await add.getByLabel("Name", { exact: true }).fill(`E2E monitor ${id}`);
    await add.getByLabel("URL", { exact: true }).fill("https://e2e-monitor.invalid/");
    await add.getByRole("button", { name: "Add monitor" }).click();
    await expect(page.getByRole("region", { name: "Notifications" }).getByText("Monitor created and checked.")).toBeVisible({ timeout: 20_000 });
    await expect(add).not.toHaveAttribute("open", "");

    // An https HTTP Monitor gets a live preview: sandboxed, no referrer, never a way into the admin.
    const preview = page.getByRole("region", { name: "Live preview" }).locator("iframe");
    await expect(preview).toHaveAttribute("src", "https://e2e-monitor.invalid/");
    await expect(preview).toHaveAttribute("sandbox", /allow-scripts/);
    await expect(preview).not.toHaveAttribute("sandbox", /allow-forms|allow-popups|allow-top-navigation/);
    await expect(preview).toHaveAttribute("referrerpolicy", "no-referrer");
    // Not Down yet (Unknown), so its row starts collapsed: expanding it shows the per-Monitor actions.
    await page.locator("details").filter({ has: page.getByRole("heading", { name: `E2E monitor ${id}`, exact: true }) }).locator("summary").first().click();
    await expect(page.getByRole("button", { name: `Check now E2E monitor ${id}` })).toBeVisible();

    await page.getByRole("button", { name: "Delete product" }).click();
    await acceptConfirm(page);
    // Regression: the form unmounted with the product and dropped this toast (ActionForm removesItself).
    await expect(page.getByRole("region", { name: "Notifications" }).getByText("Product deleted.")).toBeVisible();
    // The deleted Product's page is gone, so the button sends the admin back to the dashboard.
    await expect(page).toHaveURL(/\/admin\/monitoring$/);
    await expect(page.getByRole("heading", { name, exact: true })).toHaveCount(0);
  });
});

test.describe("settings", () => {
  test("the chatbot greeting saves and is restored", async ({ page }) => {
    const id = uniqueId();
    await page.goto("/admin/chatbot/settings");
    const greeting = page.getByLabel("Greeting", { exact: true });
    const original = await greeting.inputValue();
    await waitForHydration(page, 'textarea[name="greeting"]');
    const form = page.locator("form").filter({ has: greeting });
    try {
      await greeting.fill(`Hello from ${id}`);
      await form.getByRole("button", { name: "Save chatbot", exact: true }).click();
      await expect(page.getByText("Chatbot configuration updated.")).toBeVisible();
    } finally {
      await page.goto("/admin/chatbot/settings");
      await waitForHydration(page, 'textarea[name="greeting"]');
      await page.getByLabel("Greeting", { exact: true }).fill(original);
      await page
        .locator("form")
        .filter({ has: page.getByLabel("Greeting", { exact: true }) })
        .getByRole("button", { name: "Save chatbot", exact: true })
        .click();
      await expect(page.getByText("Chatbot configuration updated.")).toBeVisible();
    }
  });

  // Read-only: maintenance mode is never toggled, it takes the public site down for parallel tests.
  test("the maintenance section is shown without being changed", async ({ page }) => {
    await page.goto("/admin/settings");
    await expect(page.locator("#maintenance")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Maintenance mode" })).toBeVisible();
  });

  test("the owner has no Clear cache button", async ({ page }) => {
    // clearSystemCache is excluded from SUPER_ADMIN (SUPER_ADMIN_EXCLUDED in lib/auth/kit-config.ts).
    await page.goto("/admin/settings");
    await expect(page.locator("#maintenance")).toBeVisible();
    await expect(page.getByRole("button", { name: "Clear cache" })).toHaveCount(0);
  });
  // The developer's "Clear cache" success path is in global-settings.spec.ts: it
  // purges every tag, so it runs in the one-worker "global" project.
});

test.describe("backups", () => {
  test("the back-up button is disabled when storage is not configured", async ({ page }) => {
    await page.goto("/admin/backups");
    const button = page.getByRole("button", { name: /^Back up now/ });
    await expect(button).toBeVisible();
    // Never click it: it runs a real external backup. Assert the state the source renders.
    if ((await button.textContent())?.includes("(not configured)")) {
      await expect(button).toBeDisabled();
    }
  });

  test("a backup detail page is not found for a malformed or missing id", async ({ page }) => {
    // Storage is not configured on the e2e stack, and an unknown id must never confirm anything either way.
    await expectAdminNotFound(page, "/admin/backups/not-a-backup");
    await expectAdminNotFound(page, "/admin/backups/20260101T000000Z-abcdef");
  });
});

test.describe("monitoring pages", () => {
  test("the dashboard shows the fleet summary, recent incidents and a card per Product", async ({ page }) => {
    await page.goto("/admin/monitoring");
    await expect(page.getByRole("heading", { level: 1, name: "Monitoring" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Recent incidents" })).toBeVisible();
    await expect(page.getByText("E2E open incident").first()).toBeVisible();
    // The incident feed links the same Product too; the card is its heading link.
    const card = page.getByRole("heading", { name: E2E_ROWS.product.name, exact: true }).getByRole("link");
    await expect(card).toHaveAttribute("href", `/admin/monitoring/${E2E_ROWS.product.id}`);
    await expectNoErrorBoundary(page);
  });

  test("a Product page shows its Monitors, expanded when down, and its incident history", async ({ page }) => {
    await page.goto(`/admin/monitoring/${E2E_ROWS.product.id}`);
    await expect(page.getByRole("heading", { level: 1, name: E2E_ROWS.product.name })).toBeVisible();
    // A Down Monitor opens on load: its details are visible without a click.
    const row = page.locator("details").filter({ hasText: E2E_ROWS.product.monitorName }).first();
    await expect(row).toHaveAttribute("open", "");
    await expect(row.getByText("Uptime 30d")).toBeVisible();
    const history = page.getByRole("region", { name: "Incident history" });
    await expect(history.getByText("E2E open incident")).toBeVisible();
    await expect(history.getByText("E2E closed incident")).toBeVisible();
    // A plain-http target is never framed.
    await expect(page.locator("iframe")).toHaveCount(0);
    await expectNoErrorBoundary(page);
  });

  test("an unknown Product id is not found", async ({ page }) => {
    await expectAdminNotFound(page, "/admin/monitoring/does-not-exist");
  });

  test("only monitoring pages may frame other https sites", async ({ page }) => {
    const frameSrc = async (path: string) => {
      const response = await page.request.get(path);
      const csp = response.headers()["content-security-policy"] ?? "";
      return csp.split(";").map((part) => part.trim()).find((part) => part.startsWith("frame-src")) ?? "";
    };
    expect(await frameSrc(`/admin/monitoring/${E2E_ROWS.product.id}`)).toMatch(/\shttps:(\s|$)/);
    expect(await frameSrc("/admin/monitoring")).toMatch(/\shttps:(\s|$)/);
    expect(await frameSrc("/admin/users")).not.toMatch(/\shttps:(\s|$)/);
  });

  test("a sidebar visit across the CSP boundary loads a fresh document each way", async ({ page }) => {
    // A soft navigation keeps the document's CSP, so the guard turns a crossing into a full load.
    // Mid-reload the old document's context is gone; read nothing then and let the poll retry.
    const documentUrl = () => page.evaluate(() => (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming).name).catch(() => "");
    await page.goto("/admin/users");
    await page.getByRole("navigation").getByRole("link", { name: "Monitoring" }).first().click();
    await expect(page).toHaveURL(/\/admin\/monitoring$/);
    await expect.poll(documentUrl).toMatch(/\/admin\/monitoring$/);
    await page.getByRole("navigation").getByRole("link", { name: "Users" }).first().click();
    await expect(page).toHaveURL(/\/admin\/users$/);
    await expect.poll(documentUrl).toMatch(/\/admin\/users$/);
  });
});

test.describe("editor role", () => {
  test.use({ storageState: STORAGE_STATE.editor });

  // EDITOR lacks manageWebhooks, manageApiClients, manageBackups, viewEmails, monitoring:read, viewSessions (lib/auth/kit-config.ts DEFAULT_GRANTS).
  test("settings is not found for an editor", async ({ page }) => {
    await expectAdminNotFound(page, "/admin/settings");
  });

  test("webhooks is not found for an editor", async ({ page }) => {
    await expectAdminNotFound(page, "/admin/webhooks");
  });

  test("API clients is not found for an editor", async ({ page }) => {
    await expectAdminNotFound(page, "/admin/api-clients");
  });

  test("backups is not found for an editor", async ({ page }) => {
    await expectAdminNotFound(page, "/admin/backups");
    await expectAdminNotFound(page, "/admin/backups/20260101T000000Z-abcdef");
  });

  test("emails is not found for an editor", async ({ page }) => {
    await expectAdminNotFound(page, "/admin/emails");
  });

  test("monitoring and its Product pages are not found for an editor", async ({ page }) => {
    await expectAdminNotFound(page, "/admin/monitoring");
    await expectAdminNotFound(page, `/admin/monitoring/${E2E_ROWS.product.id}`);
  });
});
