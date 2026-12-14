import { openUserSheet, STORAGE_STATE, unlock, waitForHydratedPage } from "./helpers";
import { expect, hydrating, test, type Browser, type Page } from "./test";

// Whole account lifecycles, each across two browsers: the owner, and the new
// person in a fresh context. Every account here is created by the test and
// deleted at its end; the fixture users are never touched.

test.use({ storageState: STORAGE_STATE.owner });
test.describe.configure({ mode: "serial" });

const runId = () => `${test.info().workerIndex}-${Date.now().toString(36)}`;
const NEW_PASSWORD = "E2e-lifecycle-Passw0rd!";

const toast = (page: Page, text: string | RegExp) =>
  expect(page.getByRole("region", { name: "Notifications" }).getByText(text)).toBeVisible({ timeout: 15_000 });

/** A signed-out browser for the new person, closed by the caller. */
async function freshPage(browser: Browser) {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  return { context, page: hydrating(await context.newPage()) };
}

/** Unlocks the hidden login and submits these credentials. */
async function submitLogin(page: Page, email: string, password: string) {
  await unlock(page);
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}


async function deleteUser(page: Page, email: string) {
  const dialog = await openUserSheet(page, email);
  await dialog.getByLabel(`Type ${email} to confirm`, { exact: true }).fill(email);
  page.once("dialog", (confirm) => confirm.accept());
  await dialog.getByRole("button", { name: "Delete user", exact: true }).click();
  await toast(page, `${email} was deleted.`);
}

test("first login: a one-time password forces a new password, and sign out everywhere ends the session", async ({ page, browser }) => {
  test.slow();
  const email = `e2e-first-${runId()}@e2e.test`;

  await page.goto("/admin/users");
  const create = page.locator("form").filter({ has: page.getByRole("button", { name: "Create user", exact: true }) });
  await create.getByLabel("Name", { exact: true }).fill(`First ${email}`);
  await create.locator('input[name="email"]').fill(email);
  // An editor needs no second factor, so the first login ends at the password change.
  await create.getByLabel("Role", { exact: true }).selectOption("EDITOR");
  await create.getByLabel("Show me a one-time password").check();
  await create.getByRole("button", { name: "Create user", exact: true }).click();
  const temporary = page.getByLabel("Temporary password", { exact: true });
  await expect(temporary).toHaveValue(/.{12,}/, { timeout: 15_000 });
  const temporaryPassword = await temporary.inputValue();

  const person = await freshPage(browser);
  try {
    // The one-time password signs in, but only the password change is open.
    await submitLogin(person.page, email, temporaryPassword);
    // Two hops (sign-in lands on /admin, whose render redirects): allow a busy server time.
    await expect(person.page).toHaveURL(/\/admin\/account\?reason=change-password/, { timeout: 20_000 });
    await person.page.goto("/admin/blog");
    await expect(person.page).toHaveURL(/\/admin\/account\?reason=change-password/);
    // The redirect is a client navigation after goto's hydration wait: wait again, or a fill can be lost.
    await waitForHydratedPage(person.page);

    const form = person.page.locator("form").filter({ has: person.page.getByRole("button", { name: "Change password", exact: true }) });
    await form.getByLabel("Password you were given", { exact: true }).fill(temporaryPassword);
    await form.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
    await form.getByLabel("Repeat the new password", { exact: true }).fill(NEW_PASSWORD);
    await expect(form.getByLabel("Password you were given", { exact: true })).toHaveValue(temporaryPassword);
    await form.getByRole("button", { name: "Change password", exact: true }).click();
    await toast(person.page, "Password changed. Your other sessions were signed out.");

    // The panel is open now.
    await person.page.goto("/admin");
    await expect(person.page.getByRole("button", { name: /sign out/i }).first()).toBeVisible();

    // The owner ends every session of this person.
    const dialog = await openUserSheet(page, email);
    page.once("dialog", (confirm) => confirm.accept());
    await dialog.getByRole("button", { name: "Sign out everywhere", exact: true }).click();
    await toast(page, `${email} was signed out of 1 session.`);

    // Their next request is no longer signed in: the admin is hidden again.
    await person.page.goto("/admin");
    await expect(person.page.getByRole("button", { name: /sign out/i })).toHaveCount(0);

    // The old one-time password no longer works; the new one does.
    await submitLogin(person.page, email, temporaryPassword);
    await expect(person.page.getByRole("alert").filter({ hasText: "The email or password is not correct." })).toBeVisible();
    // A failed submit resets the form (React 19), email included: fill both again.
    await person.page.locator('input[name="email"]').fill(email);
    await person.page.locator('input[name="password"]').fill(NEW_PASSWORD);
    await person.page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(person.page).toHaveURL(/\/admin\/?$/, { timeout: 15_000 });
  } finally {
    await person.context.close();
  }

  await deleteUser(page, email);
});

test("invitation: the link sets a password once and the new account signs in", async ({ page, browser }) => {
  test.slow();
  const email = `e2e-invitee-${runId()}@e2e.test`;

  await page.goto("/admin/users");
  const invite = page.locator("form").filter({ has: page.getByRole("button", { name: "Create invitation", exact: true }) });
  await invite.getByLabel("Email", { exact: true }).fill(email);
  await invite.getByLabel("Role", { exact: true }).selectOption("EDITOR");
  // No email is sent in this environment: the link is shown instead.
  await invite.getByRole("checkbox", { name: /^Email the invitation/ }).uncheck();
  await invite.getByRole("button", { name: "Create invitation", exact: true }).click();
  const linkField = page.getByLabel("Invitation link", { exact: true });
  await expect(linkField).toHaveValue(/\/admin\/set-password\?token=|\/a\/[\w.-]+$/, { timeout: 15_000 });
  const link = await linkField.inputValue();

  const person = await freshPage(browser);
  try {
    await person.page.goto(link);
    await expect(person.page.getByRole("heading", { name: "Accept your invitation" })).toBeVisible();
    await person.page.getByLabel("Your name", { exact: true }).fill("E2E Invitee");
    await person.page.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
    await person.page.getByLabel("Repeat the password", { exact: true }).fill(NEW_PASSWORD);
    await person.page.getByRole("button", { name: "Save password", exact: true }).click();
    await expect(person.page).toHaveURL(/\/admin\/login\?notice=password-set/);
    await expect(person.page.getByText("Your password is saved. Sign in with it.")).toBeVisible();

    // The link works once.
    await person.page.goto(link);
    await expect(person.page.getByRole("heading", { name: "This link is no longer valid" })).toBeVisible();

    await submitLogin(person.page, email, NEW_PASSWORD);
    await expect(person.page).toHaveURL(/\/admin\/?$/, { timeout: 15_000 });
  } finally {
    await person.context.close();
  }

  // The invitation became an editor account.
  await page.goto(`/admin/users?q=${encodeURIComponent(email)}`);
  await expect(page.getByRole("row").filter({ hasText: email })).toContainText("Editor");
  await deleteUser(page, email);
});
