import { existsSync } from "node:fs";

import { expect, type Page } from "@playwright/test";

import { totpAt } from "../packages/auth-kit/src/mfa/totp";

/**
 * Signed-in browser state per role, written once by auth.setup.ts. Reusing it
 * keeps the suite well under the unlock and sign-in rate limits
 * (lib/auth/kit-config.ts: 10 unlocks and 10 sign-ins per IP per 10 minutes).
 */
export const STORAGE_STATE = {
  owner: ".tmp-e2e/state/owner.json",
  editor: ".tmp-e2e/state/editor.json",
  manager: ".tmp-e2e/state/manager.json",
  developer: ".tmp-e2e/state/developer.json",
} as const;

/** Node's flag for .env.local, only when the file exists: Node prints a warning for a missing one. */
export const ENV_FILE = existsSync(".env.local") ? ["--env-file=.env.local"] : [];

/** Required environment for the admin specs; the CI job sets all three. */
export function adminEnv() {
  const unlockPath = process.env.ADMIN_UNLOCK_PATH;
  const unlockSecret = process.env.ADMIN_LOGIN_UNLOCK_SECRET;
  const password = process.env.E2E_PASSWORD;
  if (!unlockPath || !unlockSecret || !password) {
    throw new Error("Set ADMIN_UNLOCK_PATH, ADMIN_LOGIN_UNLOCK_SECRET and E2E_PASSWORD for the admin specs");
  }
  return { unlockPath, unlockSecret, password };
}

/**
 * Waits until React has hydrated the first element matching `selector`. Typing
 * into a server-rendered form before that is lost: hydration resets the fields,
 * and the empty form then submits.
 */
export async function waitForHydration(page: Page, selector = "form"): Promise<void> {
  await page.waitForFunction((sel) => {
    const element = document.querySelector(sel);
    return element !== null && Object.keys(element).some((key) => key.startsWith("__reactFiber") || key.startsWith("__reactProps"));
  }, selector);
}

/**
 * Waits until every interactive element on a Next page is hydrated, so the first
 * click or keystroke is never lost. HTML from `dangerouslySetInnerHTML` (rich
 * text) is never hydrated and is skipped. Pages without Next's scripts (raw API
 * responses) return at once. Hidden inputs are skipped: React adds `$ACTION_*`
 * ones for bound Server Actions that never hydrate and take no input. A page
 * that never finishes hydrating fails here.
 */
export async function waitForHydratedPage(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      if (!document.querySelector('script[src*="/_next/"]')) return true;
      const keys = (node: Element) => Object.keys(node);
      const hydrated = (node: Element) => keys(node).some((key) => key.startsWith("__reactFiber"));
      const insideRawHtml = (node: Element) => {
        for (let parent = node.parentElement; parent; parent = parent.parentElement) {
          const propsKey = keys(parent).find((key) => key.startsWith("__reactProps"));
          if (propsKey) return Boolean((parent as unknown as Record<string, { dangerouslySetInnerHTML?: unknown }>)[propsKey]?.dangerouslySetInnerHTML);
        }
        return false;
      };
      return [...document.querySelectorAll("form, button, select, textarea, input:not([type=hidden]), summary, [role=button]")].every(
        (node) => hydrated(node) || insideRawHtml(node),
      );
    },
    undefined,
    { timeout: 20_000 },
  );
}

/** Opens the hidden login through the break-glass unlock form. */
export async function unlock(page: Page): Promise<void> {
  const { unlockPath, unlockSecret } = adminEnv();
  await page.goto(unlockPath);
  await page.getByLabel("Unlock secret").fill(unlockSecret);
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page).toHaveURL(/\/admin\/login/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await waitForHydration(page);
}

/** Unlocks, signs in with the shared test password and waits for the dashboard. */
/** `totpSecret`: the base32 authenticator secret, for roles that must use a strong factor. */
export async function signIn(page: Page, email: string, totpSecret?: string): Promise<void> {
  const { password } = adminEnv();
  await unlock(page);
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  if (totpSecret) {
    const code = page.getByLabel("6 digit code");
    // The password check is a server round trip; under full-suite load it can pass 5 s.
    await expect(code).toBeVisible({ timeout: 15_000 });
    // A code is single-use (replay guard): when another worker or run just used
    // this window's code, wait for the next 30 s window and try once more.
    for (let attempt = 0; ; attempt++) {
      await code.fill(totpAt(totpSecret, Date.now()));
      // The sixth digit submits the form by itself (OtpField): no button click.
      const rejected = page.getByRole("alert").filter({ hasText: "That code is not correct." });
      const outcome = await Promise.race([
        page.waitForURL(/\/admin\/?$/).then(() => "signed-in"),
        rejected.waitFor().then(() => "rejected"),
      ]);
      if (outcome === "signed-in" || attempt === 1) break;
      await page.waitForTimeout(30_000 - (Date.now() % 30_000) + 500);
    }
  }
  // First sign-ins land on a cold server (password hashing + first compile); 5 s is too tight.
  await expect(page).toHaveURL(/\/admin\/?$/, { timeout: 30_000 });
}

/** Enters an authenticator code in the open unlock dialog and waits for the dialog to close. */
export async function submitUnlockCode(page: Page, totpSecret: string): Promise<void> {
  const code = page.getByRole("textbox", { name: "Authenticator code" });
  const refused = page.getByRole("dialog").getByRole("alert").filter({ hasText: "That did not match." });
  const closed = () => code.waitFor({ state: "hidden", timeout: 15_000 }).then(() => true);
  // The next 30 s step: the sign-in at setup may already have used this one.
  await code.fill(totpAt(totpSecret, Date.now() + 30_000));
  if (await Promise.race([closed(), refused.waitFor({ timeout: 15_000 }).then(() => false)])) return;
  // A code is single-use and an earlier test used this one: wait for a new step and try once more.
  await page.waitForTimeout(30_000 - (Date.now() % 30_000) + 500);
  await code.fill(totpAt(totpSecret, Date.now() + 30_000));
  await closed();
}

/** Enters an authenticator code in the open unlock dialog and waits for the window's timer. */
export async function enterUnlockCode(page: Page, totpSecret: string): Promise<void> {
  const code = page.getByRole("textbox", { name: "Authenticator code" });
  const timer = page.getByRole("timer");
  const refused = page.getByRole("dialog").getByRole("alert").filter({ hasText: "That did not match." });
  // The next 30 s step: the sign-in at setup may already have used this one.
  await code.fill(totpAt(totpSecret, Date.now() + 30_000));
  await expect(timer.or(refused).first()).toBeVisible({ timeout: 15_000 });
  if (await timer.isVisible()) return;
  // A code is single-use and an earlier test used this one: wait for a new step and try once more.
  await page.waitForTimeout(30_000 - (Date.now() % 30_000) + 500);
  await code.fill(totpAt(totpSecret, Date.now() + 30_000));
  await expect(timer).toBeVisible({ timeout: 15_000 });
}

/** Opens the 30-minute window for sensitive AI actions, unless this session already has it open. */
export async function openUnlockWindow(page: Page, totpSecret: string): Promise<void> {
  const unlock = page.getByRole("button", { name: "Unlock with a check" });
  if (await unlock.isVisible()) {
    await unlock.click();
    await enterUnlockCode(page, totpSecret);
  }
  await expect(page.getByRole("timer")).toBeVisible();
}

/** The admin's confirmation dialog (components/admin/ui/ConfirmDialog.tsx). Call these after the click that opens it. */
export function confirmDialog(page: Page) {
  return page.getByRole("alertdialog").filter({ has: page.locator("[data-confirm]") });
}

export async function acceptConfirm(page: Page) {
  await confirmDialog(page).locator("[data-confirm]").click();
  await expect(confirmDialog(page)).toHaveCount(0);
}

export async function cancelConfirm(page: Page) {
  await confirmDialog(page).getByRole("button", { name: /^(Cancel|Go back)$/ }).click();
  await expect(confirmDialog(page)).toHaveCount(0);
}

/** Flips the blog AI switch and saves it (it asks to confirm; accepted). */
export async function flipBlogSwitch(page: Page) {
  await page.goto("/admin/ai/blog");
  // By role: while the page streams, a hidden copy of the field also has the label.
  const box = page.getByRole("checkbox", { name: "Blog AI assistant is on", exact: true });
  const before = await box.isChecked();
  await box.setChecked(!before);
  await page.getByRole("button", { name: "Save switch", exact: true }).click();
  await acceptConfirm(page);
  // Wait for the answer: a reload before it cancels the save on a slow machine.
  await expect(page.getByText(`Blog AI switched ${before ? "off" : "on"}.`, { exact: true })).toBeVisible({ timeout: 15_000 });
  await page.reload();
  await expect(box).toBeChecked({ checked: !before });
}

/**
 * Not-found check for the admin panel. Its loading.tsx starts streaming
 * before a page calls notFound(), so the status stays 200 (Next docs,
 * not-found.md); the not-found screen and its noindex tag are what count.
 */
export async function expectAdminNotFound(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await expect(page.locator('meta[name="robots"][content*="noindex"]').first()).toBeAttached();
}

/**
 * Opens the manage sheet of the user whose row shows this email. Retries a click
 * lost before hydration, but never clicks again once the sheet is open: the modal
 * makes the row inert, so a second click would wait out the whole budget.
 */
export async function openUserSheet(page: Page, email: string) {
  await page.goto(`/admin/users?q=${encodeURIComponent(email)}`);
  const dialog = page.getByRole("dialog");
  const manage = page.getByRole("row").filter({ hasText: email }).getByRole("button", { name: /^Manage/ });
  await expect(async () => {
    if (!(await dialog.isVisible())) await manage.click({ timeout: 5_000 });
    await expect(dialog).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 30_000 });
  return dialog;
}
