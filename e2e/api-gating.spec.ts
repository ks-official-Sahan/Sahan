import { expect, test } from "./test";

import { E2E_POSTS } from "./data";

// Non-admin API contracts and gating, anonymous. Only CRON_SECRET from the
// environment is ever sent as a bearer. backup, monitors and sign-in-links are
// never called with the real secret: they have external side effects.

const CONTENT_LISTS = ["posts", "projects", "services", "skills", "experience"] as const;
const CRON_PURE_DB = ["audit-prune", "blog-publish", "blog-topics", "session-cleanup"] as const;
const CRON_ALL = [...CRON_PURE_DB, "backup", "catch-up", "draft-answers", "link-health", "monitors", "sign-in-links"] as const;
const WEBHOOKS = ["resend", "brevo"] as const;
const ADMIN_GET = ["ai/sources", "blog", "chatbot/sessions", "email/diagnostics", "export/audit", "export/leads", "media", "uploads/accounts", "uploads/sign"] as const;
const ADMIN_AI_POST = ["claims", "cover", "draft", "generate-full", "generate-image", "generate-post", "playground", "seo", "sources/preview", "tools/text", "topics/step"] as const;

test.describe("headless content API", () => {
  for (const list of CONTENT_LISTS) {
    test(`GET /api/content/v1/${list} returns JSON and an OPTIONS preflight with wildcard CORS`, async ({ request }) => {
      const get = await request.get(`/api/content/v1/${list}`);
      expect(get.status()).toBe(200);
      expect(get.headers()["content-type"]).toContain("application/json");
      expect(get.headers()["access-control-allow-origin"]).toBe("*");

      const options = await request.fetch(`/api/content/v1/${list}`, { method: "OPTIONS" });
      expect(options.status()).toBe(204);
      expect(options.headers()["access-control-allow-origin"]).toBe("*");
      expect(options.headers()["access-control-allow-methods"]).toContain("GET");
    });
  }

  test("single post and CMS page endpoints answer JSON", async ({ request }) => {
    const post = await request.get(`/api/content/v1/posts/${E2E_POSTS.published.slug}`);
    expect(post.status()).toBe(200);
    expect(post.headers()["content-type"]).toContain("application/json");

    const page = await request.get("/api/content/v1/pages/home");
    expect(page.status()).toBe(200);
    expect(page.headers()["content-type"]).toContain("application/json");
  });
});

test.describe("GitHub feed refuses unsigned callers", () => {
  const cases: Array<[string, Record<string, string>]> = [
    ["no headers", {}],
    ["a malformed key", { "X-Sahan-Key": "nope", "X-Sahan-Signature": "t=1,v1=00" }],
    ["an unknown key", { "X-Sahan-Key": "ak_AAAAAAAAAAAAAAAA", "X-Sahan-Signature": `t=${Math.floor(Date.now() / 1000)},v1=00` }],
  ];
  for (const [label, headers] of cases) {
    test(`GET /api/github/v1 with ${label} is 401 with no-store`, async ({ request }) => {
      const response = await request.get("/api/github/v1", { headers });
      expect(response.status()).toBe(401);
      expect(response.headers()["cache-control"]).toContain("no-store");
      expect(await response.json()).toEqual({ error: "Unauthorized." });
      // A refusal before the key check names the request but says nothing about the key's limits.
      expect(response.headers()["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
      expect(response.headers()["ratelimit-remaining"]).toBeUndefined();
    });
  }

  test("GET /api/github/v1 echoes a sane caller request id", async ({ request }) => {
    const response = await request.get("/api/github/v1", { headers: { "X-Request-Id": "e2e-request-0001" } });
    expect(response.status()).toBe(401);
    expect(response.headers()["x-request-id"]).toBe("e2e-request-0001");
  });
});

test("health check returns ok JSON", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("application/json");
  expect(await response.json()).toMatchObject({ ok: true });
});

test.describe("cron routes", () => {
  for (const job of CRON_ALL) {
    test(`/api/cron/${job} without Authorization is 401`, async ({ request }) => {
      const response = await request.get(`/api/cron/${job}`);
      expect(response.status()).toBe(401);
    });

    test(`/api/cron/${job} with a wrong bearer is 401`, async ({ request }) => {
      const response = await request.get(`/api/cron/${job}`, { headers: { authorization: "Bearer not-the-secret" } });
      expect(response.status()).toBe(401);
    });
  }

  for (const job of CRON_PURE_DB) {
    test(`/api/cron/${job} with the real CRON_SECRET is 200`, async ({ request }) => {
      const secret = process.env.CRON_SECRET;
      test.skip(!secret, "CRON_SECRET not set in this environment");
      const response = await request.get(`/api/cron/${job}`, { headers: { authorization: `Bearer ${secret}` } });
      expect(response.status()).toBe(200);
      expect(response.headers()["content-type"]).toContain("application/json");
    });
  }
});

test.describe("email webhooks reject unsigned payloads", () => {
  for (const provider of WEBHOOKS) {
    test(`POST /api/webhooks/email/${provider} without a signature is refused`, async ({ request }) => {
      const response = await request.post(`/api/webhooks/email/${provider}`, {
        headers: { "content-type": "application/json" },
        data: { type: "delivered", data: {} },
      });
      expect([400, 401, 403, 404, 413]).toContain(response.status());
    });
  }
});

test.describe("admin API hides itself without a session", () => {
  for (const path of ADMIN_GET) {
    test(`GET /api/admin/${path} is 404`, async ({ request }) => {
      const response = await request.get(`/api/admin/${path}`);
      expect(response.status()).toBe(404);
    });
  }

  for (const route of ADMIN_AI_POST) {
    test(`POST /api/admin/ai/${route} same-origin without a session is 404`, async ({ request }, testInfo) => {
      const origin = new URL(testInfo.project.use.baseURL ?? "http://localhost:3100").origin;
      const response = await request.post(`/api/admin/ai/${route}`, {
        headers: { origin, "content-type": "application/json" },
        data: {},
      });
      expect(response.status()).toBe(404);
    });
  }
});

test("POST /api/admin/blog/check same-origin without a session is 404", async ({ request }, testInfo) => {
  const origin = new URL(testInfo.project.use.baseURL ?? "http://localhost:3100").origin;
  const response = await request.post("/api/admin/blog/check", { headers: { origin }, data: { postId: "x" } });
  expect(response.status()).toBe(404);
});

test.describe("collect beacon CSRF and contract", () => {
  test("cross-site POST to /api/collect is refused with 403", async ({ request }) => {
    const response = await request.post("/api/collect", {
      headers: { origin: "https://evil.example", "content-type": "application/json" },
      data: { p: "/", r: "" },
    });
    expect(response.status()).toBe(403);
  });

  test("same-origin POST to /api/collect with a minimal page-view body is accepted", async ({ request }, testInfo) => {
    const origin = new URL(testInfo.project.use.baseURL ?? "http://localhost:3100").origin;
    const response = await request.post("/api/collect", {
      headers: {
        origin,
        "content-type": "application/json",
        "user-agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
      },
      data: { p: "/" },
    });
    expect(response.status()).toBeGreaterThanOrEqual(200);
    expect(response.status()).toBeLessThan(300);
  });
});

test("session-status without a session cookie is 404 with no-store", async ({ request }) => {
  const response = await request.get("/api/auth/session-status");
  expect(response.status()).toBe(404);
  expect(response.headers()["cache-control"]).toContain("no-store");
});

test("unsigned media URL is 404", async ({ request }) => {
  const response = await request.get("/media/not-a-real-media-id?w=800&q=85&sig=bogus");
  expect(response.status()).toBe(404);
});
