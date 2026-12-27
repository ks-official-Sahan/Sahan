// Feedback: public page and form, owner moderation (approve, feature, order,
// delete), and the permission split (MANAGER reads, EDITOR is shut out).
import { execFileSync } from "node:child_process";
import path from "node:path";

import { expect, test } from "./test";

import { ENV_FILE, acceptConfirm, STORAGE_STATE, expectAdminNotFound, waitForHydration } from "./helpers";

const ROOT = process.cwd();

// Inserts go straight through the repo (server-only) in a child process, the
// way leads.spec.ts seeds: the public form is Turnstile-gated and fails closed in e2e.
function seedFeedback(fields: { name: string; email: string; message: string; status?: "PENDING" | "APPROVED" }): string {
  const dataPath = path.join(ROOT, "lib/data/index.ts");
  const input = { roleLine: null, rating: 5, serviceGroupId: null, status: "PENDING", spamScore: 0, ipHash: null, userAgent: null, notifyStatus: null, thanksStatus: null, rejectedAt: null, avatar: null, ...fields };
  const script = `
    const { repos } = await import(${JSON.stringify(dataPath)});
    const row = await repos.feedback.create(${JSON.stringify(input)});
    console.log(row.id);
  `;
  const out = execFileSync(
    process.execPath,
    [...ENV_FILE, "--conditions=react-server", "--import", "tsx", "--input-type=module", "-e", script],
    { cwd: ROOT, env: process.env, encoding: "utf8" },
  );
  return out.trim().split("\n").pop() as string;
}

function uniqueFeedback() {
  const id = `e2e-${test.info().workerIndex}-${Date.now().toString(36)}`;
  return { id, email: `e2e-fb-${id}@e2e.test`, name: `Writer ${id}`, message: `Working together was excellent. Reference ${id}.` };
}

test.describe("public feedback page", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("renders the form and validates before posting", async ({ page }) => {
    let posted = false;
    page.on("request", (r) => {
      if (r.url().endsWith("/api/feedback") && r.method() === "POST") posted = true;
    });
    const tokenReady = page.waitForResponse((r) => r.url().endsWith("/api/contact/token"));
    await page.goto("/feedback");
    await tokenReady;
    await expect(page.getByRole("heading", { level: 1, name: "Client feedback" })).toBeVisible();
    await waitForHydration(page, 'form input[name="name"]');
    await page.getByLabel("Name", { exact: true }).fill("Ada");
    await page.getByRole("textbox", { name: /^Email/ }).fill("not-an-email");
    await page.getByLabel("Your feedback", { exact: true }).fill("short");
    await page.getByRole("button", { name: "Send feedback" }).click();
    await expect(page.getByText("Enter a valid email.")).toBeVisible();
    await expect(page.getByText("Please agree so it can be shown on the site.")).toBeVisible();
    await expect(page.getByRole("textbox", { name: /^Email/ })).toHaveAttribute("aria-invalid", "true");
    expect(posted).toBe(false);
  });

  test("the API refuses a JSON body and a cross-origin post", async ({ request, baseURL }) => {
    const json = await request.post("/api/feedback", { data: { name: "x" }, headers: { origin: baseURL! } });
    expect(json.status()).toBe(415);
    const foreign = await request.post("/api/feedback", { multipart: { name: "x" }, headers: { origin: "https://evil.example" } });
    expect(foreign.status()).toBe(403);
  });

  test("Pending feedback never shows on the public page", async ({ page }) => {
    const fb = uniqueFeedback();
    seedFeedback(fb);
    await page.goto("/feedback");
    await expect(page.getByText(fb.message)).toHaveCount(0);
  });
});

test.describe("owner moderation", () => {
  test.use({ storageState: STORAGE_STATE.owner });

  test("approve, feature, then move to Trash from the detail page", async ({ page }) => {
    test.slow();
    const fb = uniqueFeedback();
    const id = seedFeedback(fb);

    await page.goto(`/admin/feedback?q=${encodeURIComponent(fb.email)}`);
    await expect(page.getByRole("link", { name: new RegExp(`Open feedback from ${fb.name}`) })).toBeVisible();

    await page.goto(`/admin/feedback/${id}`);
    await expect(page.getByText(fb.message)).toBeVisible();
    await expect(page.getByRole("link", { name: /Reply by email/ })).toHaveAttribute("href", `mailto:${encodeURIComponent(fb.email)}`);
    await waitForHydration(page, 'button[value="APPROVED"]');

    await page.getByRole("button", { name: "Approve" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Feedback approved." })).toBeVisible({ timeout: 15_000 });

    await waitForHydration(page, 'input[name="featured"]');
    await page.getByRole("button", { name: "Feature on site" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Featured on the home page." })).toBeVisible({ timeout: 15_000 });

    // Approved is public: the /feedback page lists it (the cache tag was invalidated).
    await expect(async () => {
      const res = await page.request.get("/feedback");
      expect(await res.text()).toContain(fb.message);
    }).toPass({ timeout: 15_000 });

    // With a rating published, the page must still load without a hydration error.
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await page.goto("/feedback");
    await expect(page.getByRole("img", { name: "Rated 5 out of 5" }).first()).toBeVisible();
    expect(pageErrors).toEqual([]);

    await page.goto("/admin/feedback");
    await expect(page.getByRole("heading", { name: "Featured order" })).toBeVisible();
    await expect(page.getByRole("button", { name: `Move up ${fb.name}` })).toBeAttached();

    await page.goto(`/admin/feedback/${id}`);
    await waitForHydration(page, 'input[name="roleLine"]');
    await page.getByRole("button", { name: "Move to Trash" }).click();
    await acceptConfirm(page);
    await expect(page).toHaveURL(/\/admin\/feedback(\?.*)?$/, { timeout: 15_000 });
    await expect(async () => {
      const res = await page.request.get("/feedback");
      expect(await res.text()).not.toContain(fb.message);
    }).toPass({ timeout: 15_000 });
  });

  test("an unknown id is not found", async ({ page }) => {
    await expectAdminNotFound(page, "/admin/feedback/does-not-exist");
  });
});

test.describe("permissions", () => {
  test.describe("manager", () => {
    test.use({ storageState: STORAGE_STATE.manager });
    test("can read but sees no moderation controls", async ({ page }) => {
      const fb = uniqueFeedback();
      const id = seedFeedback(fb);
      await page.goto(`/admin/feedback/${id}`);
      // By role: while the page streams in, a hidden copy of the text is there too.
      await expect(page.getByRole("region", { name: "Message" }).getByText(fb.message)).toBeVisible();
      await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Move to Trash" })).toHaveCount(0);
    });
  });

  test.describe("editor", () => {
    test.use({ storageState: STORAGE_STATE.editor });
    test("is shut out of the Feedback admin", async ({ page }) => {
      await expectAdminNotFound(page, "/admin/feedback");
    });
  });
});
