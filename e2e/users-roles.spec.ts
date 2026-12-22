import { expect, test, type Page } from "./test";

import { E2E_USERS } from "./data";
import { expectAdminNotFound, openUserSheet, STORAGE_STATE } from "./helpers";

// Users, invitations and roles, as the owner (SUPER_ADMIN). Every row is
// created here with a unique name and removed again by the same test, so
// parallel workers and reruns against one database never collide. The fixture
// users (owner, editor, manager) are only read, never changed.

const runId = () => `e2e-${test.info().workerIndex}-${Date.now().toString(36)}`;

/** Success or error text in the admin toast region. Toasts last 4s; a server action can take seconds under load. */
async function expectToast(page: Page, text: string | RegExp) {
  await expect(page.getByRole("region", { name: "Notifications" }).getByText(text)).toBeVisible({ timeout: 15_000 });
}

/** The list shows this text on the row of this email. Reloads until the server render catches up. */
async function expectRowShows(page: Page, email: string, text: string) {
  await expect(async () => {
    await page.goto(`/admin/users?q=${encodeURIComponent(email)}`);
    await expect(page.getByRole("row").filter({ hasText: email })).toContainText(text, { timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
}

/** A row with this email is in the list. Reloads until the server render catches up. */
async function expectRowExists(page: Page, path: string, email: string) {
  await expect(async () => {
    await page.goto(path);
    await expect(page.getByRole("row").filter({ hasText: email })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
}

/** The row with this email is gone from the list. Reloads until the removal is rendered. */
async function expectNoRow(page: Page, path: string, email: string) {
  await expect(async () => {
    await page.goto(path);
    await expect(page.getByRole("row").filter({ hasText: email })).toHaveCount(0, { timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
}


/** Unique role name (uppercase, per ROLE_NAME_PATTERN) and label for this test. */
function roleNames() {
  const roleId = runId().replace(/-/g, "_").toUpperCase();
  return { roleName: `E2E_${roleId}`, roleLabel: `E2E Role ${roleId}` };
}

/** Opens "Add a role" (retried: a click before hydration is lost) and submits the form. */
async function addRole(page: Page, roleName: string, roleLabel: string) {
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Add role", exact: true }) });
  await expect(async () => {
    await page.getByRole("button", { name: "Add a role", exact: true }).click();
    await expect(form.getByLabel("Name", { exact: true })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
  await form.getByLabel("Name", { exact: true }).fill(roleName);
  await form.getByLabel("Label", { exact: true }).fill(roleLabel);
  await form.getByLabel("Rank", { exact: true }).fill("900");
  await form.getByRole("button", { name: "Add role", exact: true }).click();
}

test.describe("users and roles (owner)", () => {
  test.use({ storageState: STORAGE_STATE.owner });
  test.describe.configure({ mode: "serial" });

  let id = "";
  let email = "";

  test("create a user, change role, disable and enable, then delete", async ({ page }) => {
    // Five round trips, each waiting on a server re-render: too long for the 30 s default under load.
    test.slow();
    id = runId();
    email = `e2e-user-${id}@e2e.test`;
    const name = `E2E User ${id}`;

    await page.goto("/admin/users");
    const create = page.locator("form").filter({ has: page.getByRole("button", { name: "Create user", exact: true }) });
    await create.getByLabel("Name", { exact: true }).fill(name);
    // Scoped by name: the invite form has the same field ids (both forms use f-email), so the label is ambiguous.
    await create.locator('input[name="email"]').fill(email);
    await create.getByLabel("Role", { exact: true }).selectOption("EDITOR");
    await create.getByLabel("Show me a one-time password").check();
    await create.getByRole("button", { name: "Create user", exact: true }).click();
    await expectToast(page, `${email} was created.`);

    // The new account is in the list.
    await page.goto(`/admin/users?q=${encodeURIComponent(email)}`);
    const row = page.getByRole("row").filter({ hasText: email });
    await expect(row).toBeVisible();

    // Role change, checked on the list (the toasts have their own test below).
    let dialog = await openUserSheet(page, email);
    await dialog.getByLabel("Role", { exact: true }).selectOption("MANAGER");
    await dialog.getByRole("button", { name: "Save role", exact: true }).click();
    await expectRowShows(page, email, "Manager");

    // Disable, then enable again, checked on the list.
    dialog = await openUserSheet(page, email);
    page.once("dialog", (confirm) => confirm.accept());
    await dialog.getByRole("button", { name: "Disable and sign out", exact: true }).click();
    await expectRowShows(page, email, "Disabled");

    // A click can land while the disable still revalidates and be lost:
    // retry, clicking only while the account still shows as disabled.
    await expect(async () => {
      const sheet = await openUserSheet(page, email);
      const enable = sheet.getByRole("button", { name: "Enable account", exact: true });
      if (await enable.isVisible()) await enable.click();
      await expectRowShows(page, email, "Active");
    }).toPass({ timeout: 45_000 });

    // Delete: the typed email must match before the button submits.
    dialog = await openUserSheet(page, email);
    await dialog.getByLabel(`Type ${email} to confirm`, { exact: true }).fill(email);
    page.once("dialog", (confirm) => confirm.accept());
    await dialog.getByRole("button", { name: "Delete user", exact: true }).click();
    // The removed row is the check.
    await expectNoRow(page, `/admin/users?q=${encodeURIComponent(email)}`, email);
  });

  test("role change, disable, enable and delete each show their success toast", async ({ page }) => {
    // Regression: the sheet keyed its role and disable forms on the saved value and
    // unmounted with a deleted row, so the refresh that came with each result
    // remounted the form and its success toast never fired.
    test.slow();
    const roleEmail = `e2e-role-${runId()}@e2e.test`;

    await page.goto("/admin/users");
    const create = page.locator("form").filter({ has: page.getByRole("button", { name: "Create user", exact: true }) });
    await create.getByLabel("Name", { exact: true }).fill(`Role ${roleEmail}`);
    await create.locator('input[name="email"]').fill(roleEmail);
    await create.getByLabel("Show me a one-time password").check();
    await create.getByRole("button", { name: "Create user", exact: true }).click();
    await expectToast(page, `${roleEmail} was created.`);

    let dialog = await openUserSheet(page, roleEmail);
    await dialog.getByLabel("Role", { exact: true }).selectOption("MANAGER");
    await dialog.getByRole("button", { name: "Save role", exact: true }).click();
    await expectToast(page, `${roleEmail} is now manager.`);
    // The select is re-keyed to the saved role, so it shows it without a reload.
    await expect(dialog.getByLabel("Role", { exact: true })).toHaveValue("MANAGER");

    page.once("dialog", (confirm) => confirm.accept());
    await dialog.getByRole("button", { name: "Disable and sign out", exact: true }).click();
    await expectToast(page, `${roleEmail} is disabled and signed out.`);

    await dialog.getByRole("button", { name: "Enable account", exact: true }).click();
    await expectToast(page, `${roleEmail} is enabled again.`);

    dialog = await openUserSheet(page, roleEmail);
    await dialog.getByLabel(`Type ${roleEmail} to confirm`, { exact: true }).fill(roleEmail);
    page.once("dialog", (confirm) => confirm.accept());
    await dialog.getByRole("button", { name: "Delete user", exact: true }).click();
    await expectToast(page, `${roleEmail} was deleted.`);
    await expect(dialog).toBeHidden();
  });

  test("create an invitation, then cancel it", async ({ page }) => {
    const inviteEmail = `e2e-invite-${id || runId()}@e2e.test`;

    await page.goto("/admin/users");
    const invite = page.locator("form").filter({ has: page.getByRole("button", { name: "Create invitation", exact: true }) });
    await invite.getByLabel("Email", { exact: true }).fill(inviteEmail);
    await invite.getByLabel("Role", { exact: true }).selectOption("EDITOR");
    // No email is sent in this environment: create the link only.
    await invite.getByRole("checkbox", { name: /^Email the invitation/ }).uncheck();
    await invite.getByRole("button", { name: "Create invitation", exact: true }).click();
    // Checked on the list, not the toast: the form re-renders with the new link, which can drop the toast.
    await expectRowExists(page, "/admin/users", inviteEmail);
    const row = page.getByRole("row").filter({ hasText: inviteEmail });
    page.once("dialog", (confirm) => confirm.accept());
    await row.getByRole("button", { name: "Cancel", exact: true }).click();
    // Checked on the list, not the toast: the row unmounts with the cancel, which drops the toast.
    await expectNoRow(page, "/admin/users", inviteEmail);
  });

  test("creating or inviting an email that already has an account is refused on the email field", async ({ page }) => {
    const taken = E2E_USERS.editor.email;
    await page.goto("/admin/users");

    const create = page.locator("form").filter({ has: page.getByRole("button", { name: "Create user", exact: true }) });
    await create.getByLabel("Name", { exact: true }).fill("Duplicate");
    await create.locator('input[name="email"]').fill(taken);
    await create.getByLabel("Role", { exact: true }).selectOption("EDITOR");
    await create.getByLabel("Show me a one-time password").check();
    await create.getByRole("button", { name: "Create user", exact: true }).click();
    await expect(create.getByText("Already has an account.")).toBeVisible();

    const invite = page.locator("form").filter({ has: page.getByRole("button", { name: "Create invitation", exact: true }) });
    await invite.getByLabel("Email", { exact: true }).fill(taken);
    await invite.getByLabel("Role", { exact: true }).selectOption("EDITOR");
    await invite.getByRole("checkbox", { name: /^Email the invitation/ }).uncheck();
    await invite.getByRole("button", { name: "Create invitation", exact: true }).click();
    await expect(invite.getByText("Already has an account.")).toBeVisible();
  });

  test("deleting a user needs their email typed exactly", async ({ page }) => {
    await page.goto("/admin/users");
    const dialog = await openUserSheet(page, E2E_USERS.editor.email);
    await dialog.getByLabel(`Type ${E2E_USERS.editor.email} to confirm`, { exact: true }).fill("someone-else@e2e.test");
    page.once("dialog", (confirm) => confirm.accept());
    await dialog.getByRole("button", { name: "Delete user", exact: true }).click();
    await expect(dialog.getByText("Does not match.")).toBeVisible();
    // Still there.
    await page.goto("/admin/users");
    await expect(page.getByRole("row").filter({ hasText: E2E_USERS.editor.email })).toBeVisible();
  });

  test("View sessions closes the sheet, so the sessions page responds", async ({ page }) => {
    const dialog = await openUserSheet(page, E2E_USERS.editor.email);
    await dialog.getByRole("link", { name: "View sessions" }).click();
    await page.waitForURL(/\/admin\/sessions\?/);
    // A real click: it fails if a modal left open on the hidden users page keeps this one inert.
    await page.getByRole("link", { name: "Show everyone's sessions" }).click();
    await expect(page).not.toHaveURL(/user=/);
    // Back on the users page the sheet stays closed and opens again.
    await page.goBack();
    await page.goBack();
    await expect(page).toHaveURL(/\/admin\/users/);
    await expect(dialog).toBeHidden();
    await page.getByRole("button", { name: /^Manage/ }).first().click();
    await expect(dialog).toBeVisible();
  });

  test("add a role, then delete it", async ({ page }) => {
    const { roleName, roleLabel } = roleNames();

    await page.goto("/admin/roles");
    await addRole(page, roleName, roleLabel);
    await expectToast(page, `Added ${roleLabel}.`);

    // Delete the role (no users hold it).
    await page.reload();
    const row = page.getByRole("row").filter({ hasText: roleLabel });
    page.once("dialog", (confirm) => confirm.accept());
    await row.getByRole("button", { name: "Delete", exact: true }).click();
    // Regression: the row unmounted with its form and dropped this toast (ActionForm removesItself).
    await expectToast(page, `Deleted ${roleLabel}.`);
    await expectNoRow(page, "/admin/roles", roleLabel);
  });

  test("granting one permission in the matrix saves", async ({ page }) => {
    // Regression: a custom role's cells were never diffed, so this saved nothing (lib/auth/kit-config.ts diffMatrix).
    const { roleName, roleLabel } = roleNames();

    await page.goto("/admin/roles");
    await addRole(page, roleName, roleLabel);
    await expectToast(page, `Added ${roleLabel}.`);

    await page.reload();
    await page.waitForFunction(() => {
      const button = [...document.querySelectorAll("button")].find((b) => b.textContent?.includes("Save permissions"));
      return Boolean(button && Object.keys(button).some((key) => key.startsWith("__reactFiber")));
    });
    await page.getByRole("checkbox", { name: `${roleLabel}: View dashboard` }).check();
    await page.getByRole("button", { name: "Save permissions", exact: true }).click();
    await expectToast(page, "Saved 1 change. They apply within a minute.");
  });
});

test.describe("manager role limits", () => {
  test.use({ storageState: STORAGE_STATE.manager });

  test("a manager cannot assign the super admin role", async ({ page }) => {
    // Read only: the sheet is opened and closed without saving.
    const dialog = await openUserSheet(page, "editor@e2e.test");
    const options = await dialog.getByLabel("Role", { exact: true }).locator("option").allTextContents();
    expect(options.length).toBeGreaterThan(0);
    expect(options).not.toContain("Super admin");
    await page.keyboard.press("Escape");
  });
});
