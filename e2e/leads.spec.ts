// Leads: public contact form, owner triage (status, note), CSV export, validation.
import { execFileSync } from "node:child_process";
import path from "node:path";

import { expect, test, type Page } from "./test";

import { STORAGE_STATE, waitForHydration } from "./helpers";

test.use({ storageState: STORAGE_STATE.owner });

const ROOT = process.cwd();

// The lead inserts go through lib/inquiries/service.ts (server-only). Run it
// in a child process with the same flags as `e2e:fixtures`, so the spec never
// needs the Turnstile-gated public form to create a row.
function seedLead(fields: { name: string; email: string; message: string; topic?: string; source?: string }): string {
  const servicePath = path.join(ROOT, "lib/inquiries/service.ts");
  const script = `
    const { createInquiry } = await import(${JSON.stringify(servicePath)});
    const row = await createInquiry({ topic: "General", source: "contact-form", ...${JSON.stringify(fields)}, spamScore: 0 });
    console.log(row.id);
  `;
  const out = execFileSync(
    process.execPath,
    ["--env-file-if-exists=.env.local", "--conditions=react-server", "--import", "tsx", "--input-type=module", "-e", script],
    { cwd: ROOT, env: process.env, encoding: "utf8" },
  );
  return out.trim().split("\n").pop() as string;
}

function uniqueLead() {
  const id = `e2e-${test.info().workerIndex}-${Date.now().toString(36)}`;
  return { id, email: `e2e-lead-${id}@e2e.test`, name: `Lead ${id}`, message: `Hello from ${id}. Please reply about the e2e check.` };
}

async function fillContactForm(page: Page, lead: { name: string; email: string; message: string }) {
  await page.getByLabel("Your name").fill(lead.name);
  await page.getByLabel("Your email").fill(lead.email);
  await page.getByLabel("Your message").fill(lead.message);
}

test.describe("public contact form", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  // Without a solved Turnstile token the form never POSTs: it falls back to the
  // mailto/copy channel. Cloudflare's script is blocked, so the result does not
  // depend on what it answers to localhost. Upgrade to the success assertion once TURNSTILE_SECRET is set.
  test("a valid submission without Turnstile falls back to the open-your-app message", async ({ page }) => {
    await page.route("https://challenges.cloudflare.com/**", (route) => route.abort());
    const lead = uniqueLead();
    const tokenReady = page.waitForResponse((r) => r.url().endsWith("/api/contact/token"));
    await page.goto("/contact");
    await tokenReady;
    await fillContactForm(page, lead);
    await page.getByRole("button", { name: "Prepare my message" }).click();
    await expect(page.getByText(/Your app should be open with the message ready/)).toBeVisible();
  });

  test.fixme("a verified submission shows the Thanks message", async () => {
    // Blocked: needs a Turnstile widget solve and TURNSTILE_SECRET; /api/contact fails closed without it.
  });

  test("an invalid email shows an error and never posts", async ({ page }) => {
    const lead = uniqueLead();
    let posted = false;
    page.on("request", (r) => {
      if (r.url().endsWith("/api/contact") && r.method() === "POST") posted = true;
    });
    const tokenReady = page.waitForResponse((r) => r.url().endsWith("/api/contact/token"));
    await page.goto("/contact");
    await tokenReady;
    await fillContactForm(page, { ...lead, email: "not-an-email" });
    await page.getByRole("button", { name: "Prepare my message" }).click();
    await expect(page.getByText("That email address does not look right.")).toBeVisible();
    await expect(page.getByLabel("Your email")).toHaveAttribute("aria-invalid", "true");
    expect(posted).toBe(false);
  });
});

test.describe("owner lead triage", () => {
  test("status and note save on the lead detail page", async ({ page }) => {
    // Several reloads, each waiting for hydration: more than the default 30 s.
    test.slow();
    const lead = uniqueLead();
    const leadId = seedLead(lead);

    await page.goto(`/admin/leads?search=${encodeURIComponent(lead.email)}`);
    await expect(async () => {
      await page.reload();
      await expect(page.getByRole("link", { name: lead.name })).toBeVisible();
    }).toPass({ timeout: 15_000 });

    await page.goto(`/admin/leads/${leadId}`);
    await expect(page.getByRole("heading", { name: lead.name })).toBeVisible();
    // Status and note forms only submit after React hydrates; wait for both.
    await page.waitForFunction(() =>
      ["select[name=\"status\"]", "form textarea[name=\"note\"]"].every((sel) => {
        const el = document.querySelector(sel);
        return !!el && Object.keys(el).some((k) => k.startsWith("__reactProps"));
      }),
    );

    const status = page.getByLabel("Status", { exact: true });
    await status.selectOption("CONTACTED");
    await expect(page.getByRole("status").filter({ hasText: "Status updated." })).toBeVisible({ timeout: 15_000 });
    // And it is saved, not only shown.
    await expect(async () => {
      await page.reload();
      await expect(page.locator('select[name="status"]')).toHaveValue("CONTACTED");
    }).toPass({ timeout: 15_000 });

    const note = `E2E note ${lead.id}`;
    // The status loop ended on a reload: typed text is wiped if hydration lands after it.
    await waitForHydration(page, 'form textarea[name="note"]');
    await page.getByPlaceholder("Add internal notes...").fill(note);
    await page.getByRole("button", { name: "Save Notes" }).click();
    await expect(page.getByText("Note saved.")).toBeVisible();
    // The note lives in the textarea value, so check it after a reload.
    await page.reload();
    await expect(page.getByPlaceholder("Add internal notes...")).toHaveValue(note);
  });

  test("Data requests shows only privacy requests, and topic search finds them", async ({ page }) => {
    const contact = uniqueLead();
    const request = { ...uniqueLead(), name: `Request ${Date.now().toString(36)}` };
    seedLead(contact);
    seedLead({ ...request, topic: "Privacy request: Delete my data", source: "privacy-request" });

    await page.goto("/admin/leads");
    await waitForHydration(page, 'input[type="search"]');
    const toggle = page.getByRole("button", { name: "Data requests" });
    await toggle.click();
    await expect(page).toHaveURL(/source=privacy-request/);
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    const list = page.getByRole("main");
    await expect(list.getByRole("link", { name: request.name })).toBeVisible();
    await expect(list.getByRole("link", { name: contact.name })).toHaveCount(0);

    await toggle.click();
    await expect(page).not.toHaveURL(/source=/);
    await page.getByRole("searchbox", { name: "Search leads" }).fill("Privacy request");
    await expect(list.getByRole("link", { name: request.name })).toBeVisible();
    await expect(list.getByRole("link", { name: contact.name })).toHaveCount(0);
  });

  test("the CSV export lists the lead for an owner", async ({ request }) => {
    const lead = uniqueLead();
    seedLead(lead);
    const res = await request.get("/api/admin/export/leads");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("text/csv");
    expect(await res.text()).toContain(lead.email);
  });

  test("the lead CSV export is a 404 without a session", async ({ playwright, baseURL }) => {
    const anon = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
    try {
      const res = await anon.get("/api/admin/export/leads");
      expect(res.status()).toBe(404);
    } finally {
      await anon.dispose();
    }
  });

  test("deleting a lead asks first, shows Inquiry deleted. and removes it", async ({ page }) => {
    const lead = uniqueLead();
    const leadId = seedLead(lead);
    await page.goto(`/admin/leads/${leadId}`);
    await expect(page.getByRole("heading", { name: lead.name })).toBeVisible();
    await waitForHydration(page, 'form textarea[name="note"]');
    const remove = page.getByRole("button", { name: "Delete lead" });

    // Cancelling the confirm leaves the lead alone.
    page.once("dialog", (dialog) => void dialog.dismiss());
    await remove.click();
    await expect(page).toHaveURL(new RegExp(`/admin/leads/${leadId}$`));

    page.once("dialog", (dialog) => void dialog.accept());
    await remove.click();
    await expect(page.getByText("Inquiry deleted.")).toBeVisible();
    await expect(page).toHaveURL(/\/admin\/leads$/);

    await page.goto(`/admin/leads?search=${encodeURIComponent(lead.email)}`);
    await expect(page.getByRole("link", { name: lead.name })).toHaveCount(0);
  });
});
