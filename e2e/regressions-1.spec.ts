// Regression tests mined from git history (batch 1).
import { expect, test } from "./test";

// Regression 131daf8: AudioContext read localStorage unguarded; a storage
// throw (blocked site data, some private modes) broke rendering of the whole site.
test("site still renders when localStorage throws", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    const boom = () => {
      throw new DOMException("blocked", "SecurityError");
    };
    Storage.prototype.getItem = boom;
    Storage.prototype.setItem = boom;
  });
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page.locator("body")).toBeVisible();
  expect(errors).toEqual([]);
});

// Regression d0444fe: request bodies were read without a cap; an oversized
// contact body must be refused with 413 before the handler parses it.
// /api/chat is not tested here: it answers 503 before reading the body while the
// chatbot is disabled, which this environment does not enable.
test("POST /api/contact refuses a body over 16 KB with 413", async ({ request, baseURL }) => {
  // Same-origin, so the shared origin check in proxy.ts passes and the body cap is what answers.
  const response = await request.post("/api/contact", {
    headers: { "content-type": "application/json", origin: baseURL ?? "" },
    data: JSON.stringify({ message: "x".repeat(17 * 1024) }),
  });
  expect(response.status()).toBe(413);
});
