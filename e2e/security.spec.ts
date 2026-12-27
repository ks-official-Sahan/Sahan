/**
 * Attack probes: the requests an attacker sends first, each with the answer the site must give.
 * Every one is refused, so nothing is written (one contact attempt is counted against a limit).
 * Own project and CI job (E2E_SUITE=security). Sign-in factors are in security-factors.spec.ts,
 * the secrets of cron and webhooks in api-gating.spec.ts.
 */
import { readFileSync } from "node:fs";

import { expect, test } from "./test";

import { adminEnv, STORAGE_STATE, unlock } from "./helpers";

const EVIL = "https://evil.example";
const json = { "content-type": "application/json" };
const originOf = (baseURL: string | undefined) => new URL(baseURL ?? "http://localhost:3100").origin;

test.describe("cross-site requests", () => {
  // A request with no Origin, or `Origin: null` (a sandboxed frame), is not from the site's own pages.
  for (const [label, headers] of [
    ["no Origin", {}],
    ["Origin: null", { origin: "null" }],
    ["another site's Origin", { origin: EVIL }],
  ] as const) {
    test(`a public write with ${label} is refused and sets no cookie`, async ({ request }) => {
      for (const [path, data] of [
        ["/api/consent", { choice: "granted" }],
        ["/api/contact", { name: "x", email: "x@example.com", message: "hello there" }],
        ["/api/chat/contact", { name: "x", email: "x@example.com", message: "hello there" }],
        ["/api/feedback", { message: "hello there" }],
      ] as const) {
        const response = await request.post(path, { headers: { ...json, ...headers }, data });
        expect(response.status(), path).toBe(403);
        expect(response.headers()["set-cookie"], path).toBeUndefined();
      }
    });
  }

  test("a signed-in admin's browser cannot be made to post from another site", async ({ browser }) => {
    const context = await browser.newContext({ storageState: STORAGE_STATE.owner });
    for (const headers of [{ origin: EVIL }, {}] as Record<string, string>[]) {
      const response = await context.request.post("/api/admin/blog/check", { headers: { ...json, ...headers }, data: { postId: "x" } });
      expect([403, 404], JSON.stringify(headers)).toContain(response.status());
    }
    // A link on another site cannot download the exports with the admin's cookies.
    for (const path of ["/api/admin/export/leads", "/api/admin/export/audit"]) {
      const response = await context.request.get(path, { headers: { "sec-fetch-site": "cross-site" } });
      expect(response.status(), path).toBe(404);
    }
    await context.close();
  });

  test("a cross-site POST to the sign-in page is hidden", async ({ request }) => {
    const response = await request.post("/admin/login", { headers: { origin: EVIL }, form: { email: "a@example.com", password: "x" } });
    expect(response.status()).toBe(404);
  });
});

test.describe("the hidden admin", () => {
  // A file ending must not take a path around the proxy (proxy.ts matcher), where the unlock gate is.
  test("stays hidden whatever the path ends in", async ({ request }) => {
    for (const path of ["/admin/x.png", "/admin/blog/x.js", "/admin/settings/a.css", "/admin/login/x.svg", "/api/admin/blog/x/revisions/y.css", "/api/admin/media.json"]) {
      const response = await request.get(path);
      expect(response.status(), path).toBe(404);
      expect(await response.text(), path).not.toMatch(/sign in|dashboard/i);
    }
  });

  test("every admin API answers 404 to a visitor", async ({ request }, testInfo) => {
    const origin = originOf(testInfo.project.use.baseURL);
    for (const path of ["ai/suggestions/image", "ai/suggestions/links", "ai/suggestions/titles", "ai/writing/outline", "ai/writing/section"]) {
      const response = await request.post(`/api/admin/${path}`, { headers: { ...json, origin }, data: {} });
      expect(response.status(), path).toBe(404);
    }
    expect((await request.get("/api/admin/blog/x/revisions/y")).status()).toBe(404);
  });

  test("a forged session cookie opens nothing", async ({ playwright, baseURL }) => {
    const { cookies } = JSON.parse(readFileSync(STORAGE_STATE.owner, "utf8")) as { cookies: { name: string; value: string }[] };
    expect(cookies.length).toBeGreaterThan(0);
    // The owner's real cookie names, each with a value the server never signed.
    const forged = await playwright.request.newContext({
      baseURL,
      extraHTTPHeaders: { cookie: cookies.map(({ name }) => `${name}=forged.value`).join("; ") },
    });
    for (const path of ["/api/admin/media", "/api/admin/export/leads", "/api/admin/blog", "/admin", "/admin/users", "/admin/settings", "/preview/about"]) {
      const response = await forged.get(path);
      expect(response.status(), path).toBe(404);
      expect(await response.text(), path).not.toContain("Admin</title>");
    }
    await forged.dispose();
  });

  test("the built-in sign-in endpoint is not served", async ({ request }, testInfo) => {
    const origin = originOf(testInfo.project.use.baseURL);
    expect((await request.get("/api/auth/sign-in/email")).status()).toBe(404);
    const post = await request.post("/api/auth/sign-in/email", { headers: { ...json, origin }, data: { email: "owner@e2e.test", password: "x" } });
    expect(post.status()).toBe(404);
  });

  test("scanner paths find nothing", async ({ request }) => {
    for (const path of ["/.env", "/.env.local", "/.git/config", "/wp-login.php", "/phpmyadmin", "/server-status", "/api/graphql", "/admin.php"]) {
      const response = await request.get(path);
      expect(response.status(), path).toBe(404);
      expect(await response.text(), path).not.toMatch(/AUTH_SECRET|DATABASE_URL|\[core\]/);
    }
  });
});

test.describe("the unlock form", () => {
  test("cannot be framed or cached", async ({ request }) => {
    const { unlockPath } = adminEnv();
    const response = await request.get(unlockPath);
    expect(response.status()).toBe(200);
    const headers = response.headers();
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["cache-control"]).toContain("no-store");
    expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  });

  test("a wrong secret sets no cookie and is never echoed", async ({ request }, testInfo) => {
    const { unlockPath } = adminEnv();
    const origin = originOf(testInfo.project.use.baseURL);
    const wrong = "wrong-secret-<script>alert(1)</script>";
    const response = await request.post(unlockPath, { headers: { origin }, form: { secret: wrong }, maxRedirects: 0 });
    expect(response.status()).toBe(303);
    // Only the one-minute "that failed" note for the form: never the unlock cookie, never the input.
    expect(response.headers()["set-cookie"]).toMatch(/^unlock_failed=secret;/);
    expect(response.headers()["set-cookie"]).not.toMatch(/admin_unlock|wrong-secret/);
    expect(response.headers().location).not.toContain("wrong-secret");
    expect(await response.text()).not.toContain("wrong-secret");
    expect((await request.get("/admin/login")).status()).toBe(404);
  });

  test("the right secret from another site, or in a link, opens nothing", async ({ request }) => {
    const { unlockPath, unlockSecret } = adminEnv();
    for (const headers of [{ origin: EVIL }, {}] as Record<string, string>[]) {
      const response = await request.post(unlockPath, { headers, form: { secret: unlockSecret }, maxRedirects: 0 });
      expect(response.status(), JSON.stringify(headers)).toBe(404);
      expect(response.headers()["set-cookie"]).toBeUndefined();
    }
    expect((await request.get(`/admin/login?secret=${encodeURIComponent(unlockSecret)}`)).status()).toBe(404);
  });

  test("an oversized body and another method are refused", async ({ request }, testInfo) => {
    const { unlockPath } = adminEnv();
    const origin = originOf(testInfo.project.use.baseURL);
    const big = await request.post(unlockPath, { headers: { origin }, form: { secret: "x".repeat(5000) }, maxRedirects: 0 });
    expect(big.status()).toBe(404);
    const put = await request.put(unlockPath, { headers: { origin }, form: { secret: "x" }, maxRedirects: 0 });
    expect(put.status()).toBe(404);
  });
});

test.describe("response headers", () => {
  test("public pages limit what a page may load and send", async ({ request }) => {
    const headers = (await request.get("/")).headers();
    const csp = headers["content-security-policy"];
    for (const rule of ["default-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'"]) expect(csp).toContain(rule);
    expect(csp).not.toContain("'unsafe-eval'");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["permissions-policy"]).toContain("camera=()");
    expect(headers["x-powered-by"]).toBeUndefined();
  });

  test("API answers carry nosniff and HSTS", async ({ request }) => {
    const headers = (await request.get("/api/health")).headers();
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["strict-transport-security"]).toContain("max-age=");
  });

  test("admin pages get a fresh script nonce and are never cached or indexed", async ({ page }) => {
    await unlock(page);
    const policies: string[] = [];
    for (let i = 0; i < 2; i++) {
      const headers = (await page.request.get("/admin/login")).headers();
      const scripts = /script-src ([^;]+)/.exec(headers["content-security-policy"])?.[1] ?? "";
      expect(scripts).toMatch(/'nonce-[^']+'/);
      expect(scripts).toContain("'strict-dynamic'");
      expect(scripts).not.toContain("'unsafe-inline'");
      expect(scripts).not.toContain("'unsafe-eval'");
      expect(headers["cache-control"]).toContain("no-store");
      expect(headers["x-robots-tag"]).toContain("noindex");
      policies.push(/'nonce-[^']+'/.exec(scripts)![0]);
    }
    expect(policies[0]).not.toBe(policies[1]);
  });
});

test.describe("machine endpoints", () => {
  test("cron routes refuse every method without the secret", async ({ request }) => {
    for (const path of ["blog-topics/step", "media-moves/step"]) {
      for (const headers of [{}, { authorization: "Bearer wrong" }] as Record<string, string>[]) {
        const response = await request.post(`/api/cron/${path}`, { headers: { ...json, ...headers }, data: { junk: true } });
        expect(response.status(), path).toBe(401);
      }
    }
    for (const path of ["token-expiry", "audit-prune", "backup"]) {
      expect((await request.get(`/api/cron/${path}`)).status(), path).toBe(401);
      expect((await request.post(`/api/cron/${path}`)).status(), path).not.toBe(200);
    }
  });

  test("a step route with the secret still checks its body", async ({ request }) => {
    const secret = process.env.CRON_SECRET;
    test.skip(!secret, "CRON_SECRET is not set");
    const response = await request.post("/api/cron/blog-topics/step", { headers: { ...json, authorization: `Bearer ${secret}` }, data: {} });
    expect(response.status()).toBe(400);
  });
});

test.describe("public APIs", () => {
  test("the content API refuses unknown and out-of-range parameters", async ({ request }) => {
    for (const query of ["x=1", "limit=0", "limit=51", "limit=abc", "cursor=garbage", "cursor=%27%20OR%201%3D1--"]) {
      const response = await request.get(`/api/content/v1/posts?${query}`);
      expect(response.status(), query).toBe(400);
      expect(response.headers()["cache-control"], query).toContain("no-store");
    }
  });

  test("the chat refuses another content type and a large body", async ({ request }, testInfo) => {
    const origin = originOf(testInfo.project.use.baseURL);
    const text = await request.post("/api/chat", { headers: { origin, "content-type": "text/plain" }, data: "hello" });
    expect(text.status()).toBe(415);
    const big = await request.post("/api/chat", { headers: { ...json, origin }, data: { messages: [{ role: "user", content: "x".repeat(9000) }] } });
    expect(big.status()).toBe(413);
  });

  test("the privacy request refuses a large body", async ({ request }, testInfo) => {
    const origin = originOf(testInfo.project.use.baseURL);
    const response = await request.post("/api/privacy-request", { headers: { ...json, origin }, data: { email: "a@example.com", message: "x".repeat(17_000) } });
    expect(response.status()).toBe(413);
  });

  test("the consent choice refuses a large body and sets no cookie", async ({ request }, testInfo) => {
    const origin = originOf(testInfo.project.use.baseURL);
    const response = await request.post("/api/consent", { headers: { ...json, origin }, data: { choice: "granted", pad: "x".repeat(2_000) } });
    expect(response.status()).toBe(400);
    expect(response.headers()["set-cookie"]).toBeUndefined();
  });

  test("the contact form refuses a token it did not issue", async ({ request }, testInfo) => {
    const origin = originOf(testInfo.project.use.baseURL);
    const response = await request.post("/api/contact", {
      headers: { ...json, origin },
      data: { name: "Mallory", email: "mallory@example.com", message: "0123456789 hello", token: "forged.token" },
    });
    expect(response.status()).toBe(403);
  });

  test("a rating with a forged visitor cookie finds nothing", async ({ request }, testInfo) => {
    const origin = originOf(testInfo.project.use.baseURL);
    const response = await request.post("/api/chat/rating", {
      headers: { ...json, origin, cookie: "sahan_chat_vid=forged" },
      data: { messageId: "x", rating: "up" },
    });
    expect(response.status()).toBe(404);
  });

  test("forged preview and one-time links open nothing", async ({ request }) => {
    for (const path of ["/preview/post/not-a-post?t=forged", "/a/forged", "/e/forged", "/s/forged"]) {
      const response = await request.get(path, { maxRedirects: 0 });
      expect(response.status(), path).toBe(404);
      expect(response.headers()["set-cookie"], path).toBeUndefined();
    }
  });

  test("markup in a query never reaches the page as markup", async ({ page }) => {
    const dialogs: string[] = [];
    page.on("dialog", (dialog) => {
      dialogs.push(dialog.message());
      void dialog.dismiss();
    });
    const payload = `"><img src=x onerror=alert(1)><script>alert(2)</script>`;
    for (const path of ["/updates", "/works", "/contact", "/"]) {
      await page.goto(`${path}?q=${encodeURIComponent(payload)}&tag=${encodeURIComponent(payload)}&page=${encodeURIComponent(payload)}`);
      expect(await page.locator("img[src='x']").count(), path).toBe(0);
    }
    expect(dialogs).toEqual([]);
  });

  test("a sign-in return address on another site is ignored", async ({ page }) => {
    await unlock(page);
    for (const target of ["https://evil.example/", "//evil.example/", "/\\evil.example", "javascript:alert(1)"]) {
      await page.goto(`/admin/login?callbackUrl=${encodeURIComponent(target)}`);
      // The form posts its return address back; the server cleans it again (lib/actions/auth.ts).
      const values = await page.locator("form input").evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));
      expect(values.join(" "), target).not.toMatch(/evil\.example|javascript:/);
      expect(await page.locator("a[href*='evil.example'], a[href^='javascript:']").count(), target).toBe(0);
    }
  });
});
