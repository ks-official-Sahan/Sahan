// Video uploads (#202): the library offers one, and refuses a wrong type or an over-limit file before sending it.
import { expect, test } from "./test";

import { STORAGE_STATE } from "./helpers";

test.use({ storageState: STORAGE_STATE.owner });

test("a video over 100 MB, or of another type, is refused with a message", async ({ page }) => {
  await page.goto("/admin/media/library");
  await page.getByRole("button", { name: "Upload video", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Upload video" });
  const input = dialog.locator('input[type="file"]');
  await expect(input).toHaveAttribute("accept", ".mp4,.webm");
  await expect(dialog.getByLabel("Alt text")).toHaveCount(0);

  // Built in the page: Playwright sends no buffer over 50 MB.
  await input.evaluate((element: HTMLInputElement) => {
    const files = new DataTransfer();
    files.items.add(new File([new Uint8Array(100 * 1024 * 1024 + 1)], "clip.mp4", { type: "video/mp4" }));
    element.files = files.files;
    element.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect(dialog.getByRole("alert")).toHaveText("This file is larger than 100 MB.");

  await input.setInputFiles({ name: "clip.mov", mimeType: "video/quicktime", buffer: Buffer.from("x") });
  await expect(dialog.getByRole("alert")).toContainText("Use mp4, webm.");
});
