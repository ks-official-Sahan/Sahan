import { totpAt } from "../packages/auth-kit/src/mfa/totp";

import { E2E_USERS } from "./data";
import { adminEnv, STORAGE_STATE, unlock } from "./helpers";
import { expect, test, type Locator, type Page } from "./test";

// Failure paths of sign-in, password change and invitation set-password, in
// the browser. Messages come from lib/actions/auth.ts, lib/actions/account.ts,
// lib/actions/set-password.ts and lib/auth/confirm-password.ts.
//
// Budgets: in e2e every caller is the unknown IP, so the per-IP limits are
// skipped; the per-email counter ("login:acct", 5 per 15 minutes, reset by a
// success) still applies. Tests that must fail repeatedly use a fresh unknown
// email, so no fixture account is ever locked.

const GENERIC = "The email or password is not correct.";
const LIMITED = "Too many attempts. Wait a while and try again.";

const runId = () => `${test.info().workerIndex}-${Date.now().toString(36)}`;
// Filtered: Next's route announcer is also role="alert".
const alert = (page: Page, text: string) => page.getByRole("alert").filter({ hasText: text });

async function submit(page: Page, email: string, password: string) {
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

test.describe("sign-in failures (signed out)", () => {
  test("an unknown email gets the same message as a wrong password, and keeps the email", async ({ page }) => {
    const email = `nobody-${runId()}@e2e.test`;
    await unlock(page);
    await submit(page, email, "Some-password-1!");
    await expect(alert(page, GENERIC)).toBeVisible();
    await expect(page).toHaveURL(/\/admin\/login/);
    await expect(page.locator('input[name="email"]')).toHaveValue(email);
    await expect(page.locator('input[name="password"]')).toHaveValue("");
  });

  test("empty email and password are refused without signing in", async ({ page }) => {
    await unlock(page);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(alert(page, GENERIC)).toBeVisible();
    await expect(page).toHaveURL(/\/admin\/login/);
  });

  test("the right email with an empty password is refused", async ({ page }) => {
    await unlock(page);
    await submit(page, E2E_USERS.editor.email, "");
    await expect(alert(page, GENERIC)).toBeVisible();
    await expect(page.locator('input[name="email"]')).toHaveValue(E2E_USERS.editor.email);
  });

  test("a retry after a wrong password needs only the password", async ({ page }) => {
    const { password } = adminEnv();
    await unlock(page);
    await submit(page, E2E_USERS.editor.email, "Wrong-password-e2e-2");
    await expect(alert(page, GENERIC)).toBeVisible();
    // The email survived the failed submit: type only the password.
    await page.locator('input[name="password"]').fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/?$/, { timeout: 20_000 });
  });

  test("after five failures for one email the sixth is locked out, even with any password", async ({ page }) => {
    test.slow();
    const email = `locked-${runId()}@e2e.test`;
    await unlock(page);
    for (let attempt = 1; attempt <= 5; attempt++) {
      await submit(page, email, `Wrong-password-${attempt}!`);
      // Each refusal re-renders the alert; wait for this attempt's before the next.
      await expect(alert(page, GENERIC)).toBeVisible();
      await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeEnabled();
    }
    await submit(page, email, "Wrong-password-6!");
    await expect(alert(page, LIMITED)).toBeVisible();
    await expect(page).toHaveURL(/\/admin\/login/);
  });

  test("the password toggle shows and hides what was typed", async ({ page }) => {
    await unlock(page);
    const input = page.locator('input[name="password"]');
    await input.fill("Visible-check-1!");
    const toggle = page.getByRole("button", { name: "Show password" });
    await expect(input).toHaveAttribute("type", "password");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect(input).toHaveAttribute("type", "text");
    await toggle.click();
    await expect(input).toHaveAttribute("type", "password");
    await expect(input).toHaveValue("Visible-check-1!");
  });

  test("an off-site callbackUrl is ignored: sign-in lands on the dashboard", async ({ page }) => {
    const { password } = adminEnv();
    await unlock(page);
    await page.goto(`/admin/login?callbackUrl=${encodeURIComponent("https://evil.example/admin")}`);
    await submit(page, E2E_USERS.editor.email, password);
    await expect(page).toHaveURL(/^http:\/\/localhost:\d+\/admin\/?$/, { timeout: 20_000 });
  });

  test("an in-panel callbackUrl is honoured after sign-in", async ({ page }) => {
    const { password } = adminEnv();
    await unlock(page);
    await page.goto(`/admin/login?callbackUrl=${encodeURIComponent("/admin/blog")}`);
    await submit(page, E2E_USERS.editor.email, password);
    await expect(page).toHaveURL(/\/admin\/blog\/?$/, { timeout: 20_000 });
  });

  test("a wrong authenticator code is refused and the code step stays open for a retry", async ({ page }) => {
    test.slow();
    const { password } = adminEnv();
    const secret = process.env.E2E_TOTP_SECRET;
    expect(secret, "Set E2E_TOTP_SECRET").toBeTruthy();
    await unlock(page);
    await submit(page, E2E_USERS.owner.email, password);
    const code = page.getByLabel("6 digit code");
    await expect(code).toBeVisible({ timeout: 15_000 });

    // A code from an hour ago is never inside the accepted window.
    await code.fill(totpAt(secret!, Date.now() - 3_600_000));
    // The sixth digit submits the form by itself (OtpField): no button click.
    await expect(alert(page, "That code is not correct.")).toBeVisible();
    await expect(page).toHaveURL(/\/admin\/login/);
    await expect(code).toBeVisible();

    // The right code still works on the same step. Another worker may have just
    // used this window's code (replay guard): then wait for the next window.
    for (let attempt = 0; ; attempt++) {
      await code.fill(totpAt(secret!, Date.now()));
      // The sixth digit submits the form by itself (OtpField): no button click.
      // Judged by the URL alone: the wrong-code alert above is still on screen,
      // so waiting for it would read a stale refusal.
      const outcome = await page.waitForURL(/\/admin\/?$/, { timeout: 10_000 }).then(
        () => "in",
        () => "rejected"
      );
      if (outcome === "in" || attempt === 1) break;
      await page.waitForTimeout(30_000 - (Date.now() % 30_000) + 500);
    }
    await expect(page).toHaveURL(/\/admin\/?$/, { timeout: 20_000 });
  });
});

test.describe("password change failures (editor)", () => {
  test.use({ storageState: STORAGE_STATE.editor });

  const passwordForm = (page: Page): Locator =>
    page.locator("form").filter({ has: page.getByRole("button", { name: "Change password", exact: true }) });

  async function attempt(page: Page, current: string, next: string, confirm = next) {
    await page.goto("/admin/account");
    const form = passwordForm(page);
    await form.getByLabel("Current password", { exact: true }).fill(current);
    await form.getByLabel("New password", { exact: true }).fill(next);
    await form.getByLabel("Repeat the new password", { exact: true }).fill(confirm);
    await form.getByRole("button", { name: "Change password", exact: true }).click();
    return form;
  }

  test("a wrong current password is refused and nothing changes", async ({ page }) => {
    const form = await attempt(page, "Not-the-current-1!", "Fresh-Passw0rd-e2e!");
    await expect(form.getByText("The current password is not correct.").first()).toBeVisible();
    await expect(form.getByLabel("Current password", { exact: true })).toHaveAttribute("aria-invalid", "true");
  });

  test("a weak new password is refused by the server, not just the meter", async ({ page }) => {
    const { password } = adminEnv();
    // Lower case and digits only: two of the four classes.
    const form = await attempt(page, password, "onlylowercase1234");
    await expect(form.getByText("Choose a stronger password.").first()).toBeVisible();
    await expect(form.getByLabel("New password", { exact: true })).toHaveAttribute("aria-invalid", "true");
  });

  test("reusing the current password as the new one is refused", async ({ page }) => {
    const { password } = adminEnv();
    const form = await attempt(page, password, password);
    await expect(form.getByText("Choose a new password, not the current one.").first()).toBeVisible();
  });

  test("the session still works after the refused changes", async ({ page }) => {
    await page.goto("/admin/account");
    await expect(page.getByRole("button", { name: /sign out/i }).first()).toBeVisible();
  });
});

test.describe("invitation set-password failures (owner invites)", () => {
  test.use({ storageState: STORAGE_STATE.owner });

  test("mismatch and weak passwords are refused without using up the link", async ({ page, browser }) => {
    test.slow();
    const email = `e2e-invite-fail-${runId()}@e2e.test`;
    await page.goto("/admin/users");
    const invite = page.locator("form").filter({ has: page.getByRole("button", { name: "Create invitation", exact: true }) });
    await invite.getByLabel("Email", { exact: true }).fill(email);
    await invite.getByLabel("Role", { exact: true }).selectOption("EDITOR");
    await invite.getByRole("checkbox", { name: /^Email the invitation/ }).uncheck();
    await invite.getByRole("button", { name: "Create invitation", exact: true }).click();
    const linkField = page.getByLabel("Invitation link", { exact: true });
    await expect(linkField).toHaveValue(/\/admin\/set-password\?token=|\/a\/[\w.-]+$/, { timeout: 15_000 });
    const link = await linkField.inputValue();

    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const person = await context.newPage();
    try {
      const fill = async (next: string, confirm: string) => {
        await person.getByLabel("Your name", { exact: true }).fill("E2E Invite Fail");
        await person.getByLabel("New password", { exact: true }).fill(next);
        await person.getByLabel("Repeat the password", { exact: true }).fill(confirm);
        await person.getByRole("button", { name: "Save password", exact: true }).click();
      };
      await person.goto(link);
      await expect(person.getByRole("heading", { name: "Accept your invitation" })).toBeVisible();

      await fill("Invite-Passw0rd-one!", "Invite-Passw0rd-two!");
      await expect(person.getByText("The two passwords differ.").first()).toBeVisible();

      await person.goto(link);
      await fill("weakpassword", "weakpassword");
      await expect(person.getByText("Choose a stronger password.").first()).toBeVisible();

      // Neither refusal spent the single-use link.
      await person.goto(link);
      await expect(person.getByRole("heading", { name: "Accept your invitation" })).toBeVisible();
    } finally {
      await context.close();
    }
  });
});
