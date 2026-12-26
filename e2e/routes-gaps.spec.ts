import { expect, test, type BrowserContext, type Page, hydrating } from "./test";

import { createToken } from "../packages/auth-kit/src/invite-token";
import { SESSION_COOKIE } from "../lib/auth/constants";
import { E2E_POSTS, E2E_USERS } from "./data";
import { STORAGE_STATE, adminEnv, expectAdminNotFound, unlock } from "./helpers";

const NO_SESSION = { cookies: [], origins: [] };
const GENERIC_RESET = "If that address has an account, a reset link was just sent to it.";
const PUBLIC_NOT_FOUND = "Oops! Page You Looking Not Found";

/** A token with a valid tag but no database row: the "no longer valid" state, never a real link. */
function unknownToken(): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("Set AUTH_SECRET for the token-state specs");
  return createToken(secret).token;
}

test.describe("anonymous auth screens", () => {
  // The admin is hidden until the unlock cookie is set, and the server allows only
  // a few unlocks per IP per 10 minutes: unlock once for the whole group.
  test.describe.configure({ mode: "serial" });
  test.use({ storageState: NO_SESSION });

  let context: BrowserContext;
  let page: Page;

  test.beforeAll(async ({ browser }) => {
    context = await browser.newContext({ storageState: NO_SESSION });
    page = hydrating(await context.newPage());
    await unlock(page);
  });

  test.afterAll(async () => {
    await context.close();
  });

  test("forgot-password renders the form and answers an unknown email with the generic message", async () => {
    await page.goto("/admin/forgot-password");
    await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
    await expect(page.getByLabel("Email")).toBeVisible();
    await expect(page.getByRole("button", { name: "Send reset link" })).toBeEnabled();

    // Turnstile is not configured in this env (no TURNSTILE_SECRET), so the action
    // skips the check and the widget is not rendered. Use an address no fixture owns.
    await expect(page.locator("iframe[src*='challenges.cloudflare.com']")).toHaveCount(0);
    await page.getByLabel("Email").fill(`nobody-${Date.now().toString(36)}@e2e.test`);
    await page.getByRole("button", { name: "Send reset link" }).click();

    await expect(page.getByRole("status")).toHaveText(GENERIC_RESET);
  });

  test("forgot-password rejects a malformed email before any lookup", async () => {
    await page.goto("/admin/forgot-password");
    await page.getByLabel("Email").fill("not-an-email");
    await page.getByRole("button", { name: "Send reset link" }).click();

    await expect(page.getByText("Enter a valid email address.")).toBeVisible();
    await expect(page.getByRole("status")).toHaveCount(0);
  });

  test("set-password without a token is not served the form (proxy sends the anonymous visitor to sign-in)", async () => {
    // proxy.ts only lets a link with a valid HMAC tag past the sign-in gate. No token
    // means no pass, so the visitor lands on the sign-in screen, never the password form.
    await page.goto("/admin/set-password");
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Choose a new password" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Accept your invitation" })).toHaveCount(0);
  });

  test("set-password with a garbage token is not served the form", async () => {
    // A token with no valid HMAC tag fails proxy.ts's gate, same as no token: sign-in screen.
    await page.goto("/admin/set-password?token=garbage.token");
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Choose a new password" })).toHaveCount(0);
  });

  test("set-password with a well-formed token that is not in the database says the link is no longer valid", async () => {
    await page.goto(`/admin/set-password?token=${encodeURIComponent(unknownToken())}`);
    await expect(page.getByRole("heading", { name: "This link is no longer valid" })).toBeVisible();
    await expect(page.getByText("Ask the person who invited you for a new one.")).toBeVisible();
  });

  test("confirm-email without a token is not served the form (proxy sends the anonymous visitor to sign-in)", async () => {
    await page.goto("/admin/confirm-email");
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "This link is no longer valid" })).toHaveCount(0);
  });

  test("confirm-email with a garbage token is not served the form (proxy sends the anonymous visitor to sign-in)", async () => {
    await page.goto("/admin/confirm-email?token=garbage.token");
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "This link is no longer valid" })).toHaveCount(0);
  });

  test("confirm-email with a well-formed token that is not in the database says the link is no longer valid", async () => {
    await page.goto(`/admin/confirm-email?token=${encodeURIComponent(unknownToken())}`);
    await expect(page.getByRole("heading", { name: "This link is no longer valid" })).toBeVisible();
    await expect(page.getByText("Ask for a new one from your account page.")).toBeVisible();
  });
});

test.describe("works hub", () => {
  for (const [role, state] of [["owner", STORAGE_STATE.owner], ["editor", STORAGE_STATE.editor]] as const) {
    test(`${role} sees the four collections (editCollections)`, async ({ browser }) => {
      // Both roles hold editCollections (lib/auth/kit-config.ts DEFAULT_GRANTS).
      const context = await browser.newContext({ storageState: state });
      try {
        const page = hydrating(await context.newPage());
        await page.goto("/admin/works");
        await expect(page.getByRole("heading", { name: "Works", exact: true })).toBeVisible();
        for (const name of ["Projects", "Experience", "Services", "Skills"]) {
          // Scoped to the page: the sidebar's Works submenu links to the same collections.
          await expect(page.getByRole("main").getByRole("link", { name: new RegExp(name) })).toHaveAttribute("href", `/admin/works/${name.toLowerCase()}`);
        }
      } finally {
        await context.close();
      }
    });
  }
});

test.describe("owner admin detail routes", () => {
  test.use({ storageState: STORAGE_STATE.owner });

  test("email detail for a nonexistent id shows the not-found screen", async ({ page }) => {
    await expectAdminNotFound(page, "/admin/emails/nonexistentemail0");
  });

  test("email detail opens the first listed delivery", async ({ page }) => {
    await page.goto("/admin/emails");
    const first = page.locator('a[href^="/admin/emails/"]').first();
    // e2e/fixtures.ts adds a row, so the list is never empty here.
    await expect(first).toBeVisible();
    const href = await first.getAttribute("href");
    await first.click();
    await expect(page).toHaveURL(new RegExp(`${href}$`));
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Providers tried" })).toBeVisible();
  });

  test("media detail for a nonexistent id shows the not-found screen", async ({ page }) => {
    await expectAdminNotFound(page, "/admin/media/nonexistentmedia0");
  });

  test("media detail opens the first listed asset", async ({ page }) => {
    await page.goto("/admin/media/library");
    const first = page.locator('#admin-main a[href^="/admin/media/"]').first();
    // e2e/fixtures.ts adds a row, so the list is never empty here.
    await expect(first).toBeVisible();
    const href = await first.getAttribute("href");
    await first.click();
    await expect(page).toHaveURL(new RegExp(`${href}$`));
    await expect(page.locator("#admin-main").getByRole("link", { name: "Library", exact: true })).toHaveAttribute("href", "/admin/media/library");
  });

  test("the Media overview opens the library, whole or filtered to one kind", async ({ page }) => {
    await page.goto("/admin/media");
    await expect(page.getByRole("region", { name: "Account health" })).toBeVisible();
    // e2e/fixtures.ts adds an image, so this kind is never empty here.
    await expect(page.getByRole("region", { name: "Storage by kind" }).getByRole("link", { name: "Images", exact: true })).toHaveAttribute("href", "/admin/media/library?kind=IMAGE");
    await page.getByRole("link", { name: "Open the library" }).click();
    await expect(page).toHaveURL(/\/admin\/media\/library$/);
    await expect(page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Library", exact: true })).toHaveAttribute("aria-current", "page");
  });

  test("library filters live in the address and come back with Back", async ({ page }) => {
    await page.goto("/admin/media/library?kind=AUDIO&origin=SITE");
    await expect(page.getByRole("textbox", { name: "Kind" })).toHaveValue("Audio");
    await expect(page.getByRole("textbox", { name: "Origin" })).toHaveValue("Site files");
    await expect(page.getByRole("heading", { name: "No media matches these filters" })).toBeVisible();
    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(page).toHaveURL(/\/admin\/media\/library$/);
    await expect(page.locator('#admin-main a[href^="/admin/media/"]').first()).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/kind=AUDIO&origin=SITE$/);
    await expect(page.getByRole("textbox", { name: "Kind" })).toHaveValue("Audio");
    // The search field follows Back too.
    await page.goto("/admin/media/library");
    await page.getByRole("textbox", { name: "Search media" }).fill("nothing has this name");
    await expect(page).toHaveURL(/q=nothing/);
    await expect(page.getByRole("heading", { name: "No media matches these filters" })).toBeVisible();
    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(page.getByRole("textbox", { name: "Search media" })).toHaveValue("");
    await page.goBack();
    await expect(page.getByRole("textbox", { name: "Search media" })).toHaveValue("nothing has this name");
  });
});

test.describe("post preview", () => {
  test.use({ storageState: STORAGE_STATE.owner });

  test("preview renders the post for a signed-in owner and hides it from a visitor", async ({ page, browser }) => {
    await page.goto("/admin/blog");
    const link = page.getByRole("link", { name: E2E_POSTS.published.title, exact: true }).first();
    const editHref = await link.getAttribute("href");
    expect(editHref).toMatch(/^\/admin\/blog\/[^/]+$/);
    const id = editHref!.split("/").pop()!;

    const signedIn = await page.goto(`/preview/post/${id}`);
    expect(signedIn?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: E2E_POSTS.published.title })).toBeVisible();

    // Fresh context with no session: the proxy rewrites to the public not-found page,
    // so the title never reaches the visitor.
    const visitor = await browser.newContext({ storageState: NO_SESSION });
    try {
      const visitorPage = hydrating(await visitor.newPage());
      await visitorPage.goto(`/preview/post/${id}`);
      const body = await visitorPage.content();
      expect(body).not.toContain(E2E_POSTS.published.title);
      expect(body).not.toContain('id="post-title"');
    } finally {
      await visitor.close();
    }
  });
});

test.describe("auth expire route", () => {
  test("a cross-site request is sent to the public not-found page and changes nothing", async ({ request }) => {
    const response = await request.get("/api/auth/expire", {
      headers: { "sec-fetch-site": "cross-site" },
      maxRedirects: 0,
    });
    expect(response.status()).toBe(303);
    expect(new URL(response.headers().location, "http://localhost").pathname).toBe("/not-found");
    expect(response.headers()["cache-control"]).toBe("no-store");
    expect(response.headers()["set-cookie"] ?? "").not.toContain(SESSION_COOKIE);
  });

  test("a same-origin request without a session goes to login with reason=expired", async ({ request }) => {
    const response = await request.get("/api/auth/expire", {
      headers: { "sec-fetch-site": "same-origin" },
      maxRedirects: 0,
    });
    expect(response.status()).toBe(303);
    const location = new URL(response.headers().location, "http://localhost");
    expect(location.pathname).toBe("/admin/login");
    expect(location.searchParams.get("reason")).toBe("expired");
  });

  test("a same-origin request with a session cookie clears it and reports reason=revoked", async ({ request }) => {
    // The server runs with the __Host- prefixed name (production), this process may not, so send both
    // forms. The made-up value is never checked: the route only tests the cookie's presence.
    const base = SESSION_COOKIE.replace(/^__Host-/, "");
    const response = await request.get("/api/auth/expire", {
      headers: { "sec-fetch-site": "same-origin", cookie: `__Host-${base}=e2e-not-a-session; ${base}=e2e-not-a-session` },
      maxRedirects: 0,
    });
    expect(response.status()).toBe(303);
    const location = new URL(response.headers().location, "http://localhost");
    expect(location.pathname).toBe("/admin/login");
    expect(location.searchParams.get("reason")).toBe("revoked");
    expect(response.headers()["set-cookie"]).toMatch(new RegExp(`${base}=;`));
  });
});

test.describe("chat route guards", () => {
  test("a cross-origin POST is rejected with 403 before any provider call", async ({ request }) => {
    const response = await request.post("/api/chat", {
      headers: { origin: "https://evil.example", "content-type": "application/json" },
      data: { sessionId: "e2e-session-1", message: "hello" },
    });
    // The shared origin check in proxy.ts answers with an empty 403, before the route runs.
    expect(response.status()).toBe(403);
  });

  test("an empty body from the same origin is refused without a provider call", async ({ request, baseURL }) => {
    // The route parses the body first (400 "Invalid request") and answers 503 "Chatbot is not
    // available" when no chat provider is on. Neither calls a provider.
    const response = await request.post("/api/chat", {
      headers: { origin: new URL(baseURL!).origin, "content-type": "application/json" },
      data: {},
    });
    expect([400, 503]).toContain(response.status());
    const body = await response.json();
    expect(typeof body.error).toBe("string");
  });
});
