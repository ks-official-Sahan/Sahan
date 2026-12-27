// Usage analytics on the Activity page (#143): the period and view choices in the URL, each chart's table, and the limits list.
// The e2e server has no provider keys, so these tests check structure and URL state, not provider traffic.
import { expect, test } from "./test";

import { STORAGE_STATE } from "./helpers";

test.describe("super admin: usage analytics", () => {
  test.use({ storageState: STORAGE_STATE.owner });

  test("the period and view are in the URL and mark the active choice", async ({ page }) => {
    await page.goto("/admin/ai/activity");
    await expect(page.getByRole("heading", { name: "Usage analytics", exact: true })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Period" }).getByRole("link", { name: "Last 30 days" })).toHaveAttribute("aria-current", "page");

    await page.getByRole("navigation", { name: "Period" }).getByRole("link", { name: "Last 7 days" }).click();
    await expect(page).toHaveURL(/period=7/);
    await expect(page.getByRole("navigation", { name: "Period" }).getByRole("link", { name: "Last 7 days" })).toHaveAttribute("aria-current", "page");

    await page.getByRole("navigation", { name: "Group by" }).getByRole("link", { name: "By model" }).click();
    await expect(page).toHaveURL(/view=model/);
    await expect(page.getByRole("navigation", { name: "Group by" }).getByRole("link", { name: "By model" })).toHaveAttribute("aria-current", "page");
  });

  test("an unknown period falls back to 30 days", async ({ page }) => {
    await page.goto("/admin/ai/activity?period=5&view=nonsense");
    await expect(page.getByRole("heading", { name: "Usage analytics", exact: true })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Period" }).getByRole("link", { name: "Last 30 days" })).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("navigation", { name: "Group by" }).getByRole("link", { name: "By provider" })).toHaveAttribute("aria-current", "page");
  });

  test("each chart has a table with the same days, zero days included, in UTC", async ({ page }) => {
    await page.goto("/admin/ai/activity?period=7");
    await page.getByText("Numbers by day: Attempts per day", { exact: true }).click();
    await page.getByText("Numbers by day: Estimated cost per day", { exact: true }).click();
    const attempts = page.getByRole("table", { name: "Attempts per day, last 7 days" });
    await expect(attempts).toBeVisible();
    // Seven days, oldest first, each with a row even when nothing was used.
    await expect(attempts.getByRole("row")).toHaveCount(8);
    await expect(page.getByRole("table", { name: "Estimated cost per day, last 7 days" })).toBeVisible();
    await expect(page.getByText("Figures come from the daily totals, in UTC.")).toBeVisible();
  });

  test("the limits list states the state in words, not colour alone", async ({ page }) => {
    await page.goto("/admin/ai/activity");
    await expect(page.getByRole("heading", { name: "Usage against limits", exact: true })).toBeVisible();
    // Either there are no limits, or each meter's text names its state.
    const none = page.getByText("No limit is set. Set one on a provider's page.");
    if (await none.isVisible()) return;
    await expect(page.getByText(/Under 80%\.|80% or more of the limit\.|Reached\.|Unknown\./).first()).toBeVisible();
  });
});
