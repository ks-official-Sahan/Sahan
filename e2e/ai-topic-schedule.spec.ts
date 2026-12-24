// The Topic queue's daily schedule (#163): off by default, and its default length and tone reach the add form.
// No provider or QStash call: the local server has no QSTASH_TOKEN.
import { expect, test } from "./test";

import { STORAGE_STATE } from "./helpers";

test.use({ storageState: STORAGE_STATE.owner });

test("the schedule starts off, says QStash is missing, and saves its defaults", async ({ page }) => {
  await page.goto("/admin/ai/blog");
  const form = page.locator("form", { has: page.getByRole("button", { name: "Save schedule" }) });
  const on = form.getByRole("checkbox", { name: "Write one draft a day from the Topic queue" });
  await expect(on).not.toBeChecked();
  await expect(form.getByText("QStash is not configured")).toBeVisible();

  const save = async (length: string, tone: string, enabled: boolean) => {
    await form.getByLabel("Default length").selectOption(length);
    await form.getByLabel("Default tone").selectOption(tone);
    await on.setChecked(enabled);
    await form.getByRole("button", { name: "Save schedule" }).click();
    await expect(page.getByText(`Saved. The daily schedule is ${enabled ? "on" : "off"}.`).first()).toBeVisible();
  };
  try {
    await save("Long", "Casual", true);
    await page.goto("/admin/ai/topics");
    await page.getByText("Add a topic", { exact: true }).click();
    await expect(page.getByLabel("Length")).toHaveValue("Long");
    await expect(page.getByLabel("Tone")).toHaveValue("Casual");
  } finally {
    await page.goto("/admin/ai/blog");
    await save("Medium", "Professional", false);
  }
});
