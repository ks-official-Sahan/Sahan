import { expect, test } from "./test";

import { adminEnv, unlock } from "./helpers";

// A form's error belongs to one attempt. If the error page is the answer to a
// POST, Refresh re-posts the attempt and shows the error again (and spends
// another attempt). Each test fails a form, reloads, and expects a clean form.
// A dialog on reload would mean the browser is asking to re-send a POST.

test("unlock form: a refused attempt shows its error once, and a reload clears it", async ({ page }) => {
  const { unlockPath } = adminEnv();
  const posts: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST") posts.push(request.url());
  });
  await page.goto(unlockPath);
  await page.getByLabel("Unlock secret").fill("not-the-secret-e2e");
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${unlockPath}$`));
  expect(posts).toHaveLength(1);

  const reloaded = await page.reload();
  expect(reloaded?.status()).toBe(200);
  expect(reloaded?.request().method()).toBe("GET");
  expect(posts, "a reload must not repeat the attempt").toHaveLength(1);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByLabel("Unlock secret")).not.toHaveAttribute("aria-invalid", "true");
  await expect(page.getByLabel("Unlock secret")).toHaveValue("");
});

test("sign-in form: a refused sign-in shows its error once, and a reload clears it", async ({ page }) => {
  await unlock(page);
  await page.locator('input[name="email"]').fill("nobody-e2e@example.com");
  await page.locator('input[name="password"]').fill("not-the-password-e2e");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  const error = page.locator("form").getByRole("alert");
  await expect(error).toBeVisible({ timeout: 15_000 });

  const reloaded = await page.reload();
  expect(reloaded?.request().method()).toBe("GET");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.locator("form").getByRole("alert")).toHaveCount(0);
});

test("contact form: field errors do not survive a reload", async ({ page }) => {
  await page.goto("/contact");
  const form = page.locator("form").filter({ has: page.locator('input[name="name"]') });
  const name = form.locator('input[name="name"]');
  // Retried: a submit before hydration is not prevented.
  await expect(async () => {
    await form.locator('button[type="submit"]').click();
    await expect(name).toHaveAttribute("aria-invalid", "true", { timeout: 2_000 });
  }).toPass({ timeout: 15_000 });

  const reloaded = await page.reload();
  expect(reloaded?.request().method()).toBe("GET");
  await expect(name).not.toHaveAttribute("aria-invalid", "true");
  await expect(form.locator('[id$="-name-error"]')).toHaveCount(0);
});

test("unlock form: a HEAD request does not use up the refusal message", async ({ page }) => {
  const { unlockPath } = adminEnv();
  await page.goto(unlockPath);
  const refused = await page.request.post(unlockPath, {
    form: { secret: "not-the-secret-e2e" },
    headers: { origin: new URL(page.url()).origin },
    maxRedirects: 0,
  });
  expect(refused.status()).toBe(303);
  await page.request.head(unlockPath);
  await page.goto(unlockPath);
  await expect(page.getByRole("alert")).toBeVisible();
});
