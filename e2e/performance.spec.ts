/**
 * Performance budgets for the public pages, and a short burst of visitors. Runs alone, one test at
 * a time, against a production build:  E2E_SUITE=performance pnpm e2e:local
 * Sizes and shifts are the same on every machine; the times are Google's "good" limits, measured
 * on loopback, so passing them is the least a page must do, not a forecast for real networks.
 */
import { E2E_POSTS } from "./data";
import { expect, test } from "./test";

const PAGES = ["/", "/about", "/works", "/updates", `/updates/${E2E_POSTS.published.slug}`, "/contact", "/feedback", "/cv"];
const KB = 1024;
/** The home page also loads three.js for its 3D hero, after the first paint. */
const HOME_SCRIPT_BYTES = 410 * KB;
const BUDGET = { scriptBytes: 340 * KB, documentBytes: 90 * KB, elements: 5_000, largestPaintMs: 2_500, layoutShift: 0.1 };

for (const path of PAGES) {
  test(`${path} stays inside its budget`, async ({ page }) => {
    await page.addInitScript(() => {
      const seen = { paint: 0, shift: 0 };
      (window as unknown as { __perf: typeof seen }).__perf = seen;
      new PerformanceObserver((list) => { for (const entry of list.getEntries()) seen.paint = entry.startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) if (!entry.hadRecentInput) seen.shift += entry.value;
      }).observe({ type: "layout-shift", buffered: true });
    });
    await page.goto(path, { waitUntil: "load" });
    await page.waitForTimeout(1_000); // late images and lazy chunks land here
    const seen = await page.evaluate(() => {
      const scripts = (performance.getEntriesByType("resource") as PerformanceResourceTiming[]).filter((entry) => new URL(entry.name).pathname.endsWith(".js"));
      const [document_] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
      const { paint, shift } = (window as unknown as { __perf: { paint: number; shift: number } }).__perf;
      return {
        scriptBytes: scripts.reduce((sum, entry) => sum + entry.encodedBodySize, 0),
        documentBytes: document_.encodedBodySize,
        elements: document.querySelectorAll("*").length,
        largestPaintMs: Math.round(paint),
        layoutShift: Number(shift.toFixed(3)),
      };
    });
    test.info().annotations.push({ type: "measured", description: JSON.stringify(seen) });
    console.log(path, JSON.stringify(seen));
    expect(seen.scriptBytes, "the page loaded scripts").toBeGreaterThan(0);
    expect(seen.largestPaintMs, "a largest paint was seen").toBeGreaterThan(0);
    const budget = path === "/" ? { ...BUDGET, scriptBytes: HOME_SCRIPT_BYTES } : BUDGET;
    for (const key of Object.keys(budget) as (keyof typeof BUDGET)[]) expect.soft(seen[key], key).toBeLessThanOrEqual(budget[key]);
  });
}

test("400 requests from 20 visitors at once all succeed, 95% within a second", async ({ request }) => {
  const times: number[] = [];
  const failed: string[] = [];
  let next = 0;
  const visitor = async () => {
    while (next < 400) {
      const path = PAGES[next++ % PAGES.length];
      const start = performance.now();
      const response = await request.get(path);
      times.push(performance.now() - start);
      if (response.status() !== 200) failed.push(`${path} ${response.status()}`);
      await response.dispose();
    }
  };
  await Promise.all(Array.from({ length: 20 }, visitor));
  times.sort((a, b) => a - b);
  const p95 = Math.round(times[Math.floor(times.length * 0.95)]);
  console.log(`burst: ${times.length} requests, median ${Math.round(times[times.length >> 1])} ms, p95 ${p95} ms`);
  expect(failed).toEqual([]);
  expect(p95).toBeLessThan(1_000);
});
