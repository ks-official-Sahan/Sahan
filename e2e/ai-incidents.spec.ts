// Provider incidents on the AI overview (#144). Needs no provider key: with none configured,
// no incident can open, so the overview says so in words.
import { expect, test } from "./test";

import { STORAGE_STATE } from "./helpers";

test.describe("super admin", () => {
  test.use({ storageState: STORAGE_STATE.owner });

  test("the AI overview has a Provider incidents section, and says when none is open", async ({ page }) => {
    await page.goto("/admin/ai");
    await expect(page.getByRole("heading", { name: "AI overview", exact: true })).toBeVisible();
    const section = page.getByRole("region", { name: "Provider incidents", exact: true });
    await expect(section).toBeVisible();
    await expect(section.getByText("No provider is failing now.")).toBeVisible();
  });
});
