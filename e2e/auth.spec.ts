import { expect, test } from "./test";

import { E2E_USERS } from "./data";
import { signIn, unlock } from "./helpers";

test("a wrong password is refused with a generic message", async ({ page }) => {
  await unlock(page);
  await page.locator('input[name="email"]').fill(E2E_USERS.editor.email);
  await page.locator('input[name="password"]').fill("Wrong-password-e2e-1");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  // The same text for an unknown email and a wrong password (lib/actions/auth.ts),
  // so the form never reveals whether an account exists.
  // Filtered: Next's route announcer is also role="alert".
  await expect(page.getByRole("alert").filter({ hasText: "The email or password is not correct." })).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/login/);
  // Only the password clears; the email stays so a retry is one field.
  await expect(page.locator('input[name="email"]')).toHaveValue(E2E_USERS.editor.email);
  await expect(page.locator('input[name="password"]')).toHaveValue("");
});

test("an editor signs in, reaches the dashboard and signs out", async ({ page }) => {
  await signIn(page, E2E_USERS.editor.email);
  await expect(page.getByRole("navigation").first()).toBeVisible();

  await page.getByRole("button", { name: /sign out/i }).first().click();
  await expect(page).not.toHaveURL(/\/admin\/?$/);
  const back = await page.goto("/admin");
  expect(back?.url()).not.toMatch(/\/admin\/?$/);
});
