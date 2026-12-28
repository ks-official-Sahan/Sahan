import { expect, test } from "./test";

/**
 * Visual regression: a picture of each page's first screen, compared with the last
 * accepted one. It catches what no other suite reads: a colour, a gap, a moved block.
 *
 * The accepted pictures are not in the repository (they differ per operating system).
 * CI keeps the ones from the default branch and compares a pull request with them
 * (.github/workflows/visual.yml). Locally: run once with --update-snapshots, change the
 * code, run again. Pictures: .tmp-e2e/visual. A failed test keeps the difference in the report.
 */

const PAGES = ["/", "/about", "/works", "/updates", "/contact", "/feedback", "/privacy", "/terms", "/no-such-page"];
const SCREENS = [
  { name: "desktop", width: 1280, height: 800 },
  { name: "phone", width: 390, height: 844 },
];

for (const screen of SCREENS) {
  test.describe(screen.name, () => {
    test.use({ viewport: { width: screen.width, height: screen.height } });

    for (const path of PAGES) {
      test(`${path} looks as accepted`, async ({ page }) => {
        await page.emulateMedia({ reducedMotion: "reduce" });
        await page.goto(path);
        await page.evaluate(() => document.fonts.ready);
        await expect(page).toHaveScreenshot(`${screen.name}${path === "/" ? "-home" : path.replaceAll("/", "-")}.png`, {
          animations: "disabled",
          caret: "hide",
          // What changes by itself: 3D and video, pictures from another host, and dates like "3 days ago".
          mask: [page.locator("canvas, video, iframe, time")],
          maxDiffPixelRatio: 0.01,
        });
      });
    }
  });
}
