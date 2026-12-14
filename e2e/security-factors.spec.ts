import { totpAt } from "../packages/auth-kit/src/mfa/totp";
import { openUserSheet, STORAGE_STATE, unlock } from "./helpers";
import { expect, hydrating, test, type Browser, type BrowserContext, type Page } from "./test";

// Second factors, passkeys and sessions on /admin/account, each for a throwaway
// EDITOR the test creates and deletes. The fixture users are never touched.

test.use({ storageState: STORAGE_STATE.owner });
test.describe.configure({ mode: "serial" });

const runId = () => `${test.info().workerIndex}-${Date.now().toString(36)}`;
const NEW_PASSWORD = "E2e-security-Passw0rd!";
const WRONG_CODE = "000000";

type Person = { context: BrowserContext; page: Page };

const toast = (page: Page, text: string | RegExp) =>
  expect(page.getByRole("region", { name: "Notifications" }).getByText(text)).toBeVisible({ timeout: 15_000 });

/** A signed-out browser for the new person, closed by the caller. */
async function freshPage(browser: Browser): Promise<Person> {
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

/** Creates an EDITOR as the owner, then changes its one-time password to NEW_PASSWORD. */
async function createEditor(page: Page, browser: Browser, email: string, made: { created: boolean }): Promise<Person> {
  await page.goto("/admin/users");
  const create = page.locator("form").filter({ has: page.getByRole("button", { name: "Create user", exact: true }) });
  await create.getByLabel("Name", { exact: true }).fill(`Security ${email}`);
  await create.locator('input[name="email"]').fill(email);
  // An editor needs no second factor to start, so the test enrols its own.
  await create.getByLabel("Role", { exact: true }).selectOption("EDITOR");
  await create.getByLabel("Show me a one-time password").check();
  await create.getByRole("button", { name: "Create user", exact: true }).click();
  made.created = true;
  const temporary = page.getByLabel("Temporary password", { exact: true });
  await expect(temporary).toHaveValue(/.{12,}/, { timeout: 15_000 });
  const temporaryPassword = await temporary.inputValue();

  const person = await freshPage(browser);
  try {
    await submitLogin(person.page, email, temporaryPassword);
    await expect(person.page).toHaveURL(/\/admin\/account\?reason=change-password/, { timeout: 15_000 });
    const form = person.page.locator("form").filter({ has: person.page.getByRole("button", { name: "Change password", exact: true }) });
    await form.getByLabel("Password you were given", { exact: true }).fill(temporaryPassword);
    await form.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
    await form.getByLabel("Repeat the new password", { exact: true }).fill(NEW_PASSWORD);
    await form.getByRole("button", { name: "Change password", exact: true }).click();
    await toast(person.page, "Password changed. Your other sessions were signed out.");
    return person;
  } catch (failure) {
    await person.context.close();
    throw failure;
  }
}

/** Submits a fresh TOTP code; a rejected one (replay or stale window) is retried once in the next 30 s window. */
async function codeUntil(secret: string, submit: (code: string) => Promise<"ok" | "rejected">): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    if ((await submit(totpAt(secret, Date.now()))) === "ok" || attempt === 1) return;
    await new Promise((resolve) => setTimeout(resolve, 30_000 - (Date.now() % 30_000) + 500));
  }
}

const rejectedAlert = (page: Page) => page.getByRole("alert").filter({ hasText: "That code is not correct." });

/** Second step of sign-in with an authenticator code. */
async function signInWithTotp(page: Page, secret: string) {
  const code = page.getByLabel("6 digit code", { exact: true });
  await expect(code).toBeVisible();
  await codeUntil(secret, async (value) => {
    await code.fill(value);
    await page.getByRole("button", { name: "Verify and sign in", exact: true }).click();
    return Promise.race([
      page.waitForURL(/\/admin\/?$/).then(() => "ok" as const),
      rejectedAlert(page).waitFor().then(() => "rejected" as const),
    ]);
  });
  await expect(page).toHaveURL(/\/admin\/?$/);
}

/** Second step with a recovery code: two wrong answers open the other ways (FAILURES_BEFORE_OPTIONS). */
async function signInWithRecoveryCode(page: Page, email: string, recovery: string) {
  await submitLogin(page, email, NEW_PASSWORD);
  await expect(page.getByLabel("6 digit code", { exact: true })).toBeVisible();
  for (let i = 0; i < 2; i++) {
    await page.getByLabel("6 digit code", { exact: true }).fill(WRONG_CODE);
    await page.getByRole("button", { name: "Verify and sign in", exact: true }).click();
    await expect(rejectedAlert(page)).toBeVisible();
  }
  // The other-ways list opens by itself after repeated failures.
  const others = page.getByRole("region", { name: "Other ways to confirm it is you" });
  await expect(others).toBeVisible();
  await others.getByRole("button", { name: /^Recovery code/ }).click();
  await page.getByLabel("Recovery code", { exact: true }).fill(recovery);
  await page.getByRole("button", { name: "Verify and sign in", exact: true }).click();
}

async function signOut(page: Page) {
  // First match is the header menu; the account page also has per-session "Sign out" buttons.
  await page.getByRole("button", { name: "Sign out", exact: true }).first().click();
  await expect(page.getByRole("button", { name: "Sign out", exact: true })).toHaveCount(0);
}

test("authenticator app: enrol, sign in with a code, use a recovery code, remove", async ({ page, browser }) => {
  // Three code steps; the per-step replay guard can make each wait for the next 30 s window.
  test.setTimeout(240_000);
  const email = `e2e-totp-${runId()}@e2e.test`;
  const made = { created: false };
  let person: Person | undefined;
  try {
    person = await createEditor(page, browser, email, made);
    const me = person.page;

    await me.goto("/admin/account");
    await me.getByRole("button", { name: "Set up an authenticator app", exact: true }).click();
    const secret = await me.locator("p").filter({ hasText: "Cannot scan? Enter this key in the app:" }).locator("code").innerText();
    const confirm = me.locator("form").filter({ has: me.getByRole("button", { name: "Confirm", exact: true }) });
    const codes = me.getByRole("region", { name: "Your new recovery codes" });
    await codeUntil(secret, async (value) => {
      await confirm.getByLabel("6 digit code", { exact: true }).fill(value);
      await confirm.getByRole("button", { name: "Confirm", exact: true }).click();
      return Promise.race([
        codes.waitFor().then(() => "ok" as const),
        rejectedAlert(me).waitFor().then(() => "rejected" as const),
      ]);
    });
    await expect(codes).toBeVisible();
    // Each recovery code works once; keep the first for the sign-in below.
    const recovery = (await codes.locator("li").allInnerTexts())[0];
    expect(recovery).toBeTruthy();
    await codes.getByRole("button", { name: "I saved them", exact: true }).click();

    await signOut(me);
    await submitLogin(me, email, NEW_PASSWORD);
    await signInWithTotp(me, secret);
    await signOut(me);

    await signInWithRecoveryCode(me, email, recovery);
    await expect(me).toHaveURL(/\/admin\/?$/);
    await signOut(me);

    // The same recovery code is spent: the second use is rejected on the code step.
    await signInWithRecoveryCode(me, email, recovery);
    await expect(rejectedAlert(me)).toBeVisible();
    await expect(me).not.toHaveURL(/\/admin\/?$/);
    await expect(me.getByLabel("Recovery code", { exact: true })).toBeVisible();

    await submitLogin(me, email, NEW_PASSWORD);
    await signInWithTotp(me, secret);
    await me.goto("/admin/account");
    const regenerate = me.locator("details").filter({ hasText: "Make new recovery codes" });
    await regenerate.locator("summary").click();
    await regenerate.getByLabel("Your password", { exact: true }).fill(NEW_PASSWORD);
    await regenerate.getByRole("button", { name: "Make new recovery codes", exact: true }).click();
    await toast(me, "New recovery codes made. The old ones no longer work.");
    await expect(codes).toBeVisible();
    expect((await codes.locator("li").allInnerTexts())[0]).not.toBe(recovery);
    await codes.getByRole("button", { name: "I saved them", exact: true }).click();

    const remove = me.locator("details").filter({ hasText: "Remove the app" });
    await remove.locator("summary").click();
    await remove.getByLabel("Your password", { exact: true }).fill(NEW_PASSWORD);
    await remove.getByRole("button", { name: "Remove the app", exact: true }).click();
    // The form unmounts with its result; the toast must still show.
    await toast(me, "Authenticator app removed.");
    await expect(me.getByRole("heading", { name: "Authenticator app", exact: true }).locator("..")).toContainText("Not set up");
  } finally {
    await person?.context.close();
    if (made.created) await deleteUser(page, email);
  }
});

test("passkey: add and remove with a virtual authenticator", async ({ page, browser }) => {
  test.slow();
  const email = `e2e-passkey-${runId()}@e2e.test`;
  const made = { created: false };
  let person: Person | undefined;
  try {
    person = await createEditor(page, browser, email, made);
    const me = person.page;

    // A virtual platform authenticator answers the browser's WebAuthn prompt without a device.
    const cdp = await person.context.newCDPSession(me);
    await cdp.send("WebAuthn.enable");
    await cdp.send("WebAuthn.addVirtualAuthenticator", {
      options: {
        protocol: "ctap2",
        transport: "internal",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });

    await me.goto("/admin/account");
    await me.getByLabel("Name (optional)", { exact: true }).fill("E2E key");
    await me.getByRole("button", { name: "Add a passkey", exact: true }).click();
    const item = me.getByRole("listitem").filter({ hasText: "E2E key" });
    await expect(item).toContainText("not used yet", { timeout: 15_000 });

    await item.locator("summary").click();
    await item.getByLabel("Your password", { exact: true }).fill(NEW_PASSWORD);
    await item.getByRole("button", { name: "Remove", exact: true }).click();
    await toast(me, "Passkey removed.");
    await expect(me.getByRole("listitem").filter({ hasText: "E2E key" })).toHaveCount(0);
  } finally {
    await person?.context.close();
    if (made.created) await deleteUser(page, email);
  }
});

test("sessions: end other sessions, and an admin revoke signs a device out", async ({ page, browser }) => {
  test.slow();
  const email = `e2e-sessions-${runId()}@e2e.test`;
  const made = { created: false };
  let a: Person | undefined;
  let b: Person | undefined;
  try {
    a = await createEditor(page, browser, email, made);
    b = await freshPage(browser);
    await submitLogin(b.page, email, NEW_PASSWORD);
    await expect(b.page).toHaveURL(/\/admin\/?$/, { timeout: 15_000 });

    // Device A keeps its session and ends the other one (device B).
    await a.page.goto("/admin/account");
    await a.page.getByRole("button", { name: "Sign out all other sessions", exact: true }).click();
    await toast(a.page, "Ended 1 other session.");

    await b.page.goto("/admin");
    await expect(b.page.getByRole("button", { name: /sign out/i })).toHaveCount(0);

    // Device B signs in again; A signs out so the owner's list holds only B's session.
    await submitLogin(b.page, email, NEW_PASSWORD);
    await expect(b.page).toHaveURL(/\/admin\/?$/, { timeout: 15_000 });
    await signOut(a.page);

    await page.goto(`/admin/sessions?q=${encodeURIComponent(email)}`);
    // Only B's session still has an "End session" button; ended rows have none.
    const row = page.getByRole("row").filter({ hasText: email });
    // No confirm here, and the row leaves the list with the result: the toast must still show.
    await row.getByRole("button", { name: "End session", exact: true }).click();
    await toast(page, "Session ended. That device is signed out on its next request.");

    await b.page.goto("/admin");
    await expect(b.page.getByRole("button", { name: /sign out/i })).toHaveCount(0);
  } finally {
    await a?.context.close();
    await b?.context.close();
    if (made.created) await deleteUser(page, email);
  }
});

// No mail sink here: the production build refuses the capture provider by design
// (AGENTS.md), and no real provider is configured. So this checks the failure
// path: a clear error, and the address unchanged. The sent path needs a real mail sink; not covered here.
test("email change with no mail provider shows an error and changes nothing", async ({ page, browser }) => {
  test.slow();
  const prefix = `e2e-email-${runId()}`;
  const email = `${prefix}@e2e.test`;
  const newEmail = `${prefix}-new@e2e.test`;
  const made = { created: false };
  let person: Person | undefined;
  try {
    person = await createEditor(page, browser, email, made);
    const me = person.page;

    await me.goto("/admin/account");
    // Scoped: the password form has its own "Current password" field.
    const form = me.locator("form").filter({ has: me.getByRole("button", { name: "Send confirmation link", exact: true }) });
    await form.getByLabel("New email", { exact: true }).fill(newEmail);
    await form.getByLabel("Current password", { exact: true }).fill(NEW_PASSWORD);
    await form.getByRole("button", { name: "Send confirmation link", exact: true }).click();
    await expect(form.getByRole("alert")).toHaveText("The confirmation link could not be emailed. Check the email settings and try again.", { timeout: 15_000 });
    await me.reload();
    await expect(me.getByText(`Current address: ${email}`, { exact: true })).toBeVisible();
  } finally {
    await person?.context.close();
    if (made.created) await deleteUser(page, email);
  }
});
