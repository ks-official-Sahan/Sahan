/**
 * Performance budgets for the public pages, then load: bursts, a ramp, a steady minute and a flood
 * of misses. Runs alone, one test at a time, against a production build:
 *   E2E_SUITE=performance pnpm e2e:local
 * Sizes and shifts are the same on every machine; the times are Google's "good" limits, measured
 * on loopback, so passing them is the least a page must do, not a forecast for real networks.
 */
import { appendFileSync } from "node:fs";

import type { APIRequestContext, Page } from "@playwright/test";

import { E2E_POSTS } from "./data";
import { expect, test } from "./test";

const PAGES = ["/", "/about", "/works", "/updates", `/updates/${E2E_POSTS.published.slug}`, "/contact", "/feedback", "/cv", "/privacy", "/privacy/request", "/terms"];
/** What a reader, an app or an agent fetches without a browser. The token is signed on each request, so it is never cached. */
const FILES = ["/api/content/v1/projects", "/api/content/v1/posts", "/api/content/v1/services", "/rss.xml", "/sitemap.xml", "/llms.txt", "/api/health", "/api/contact/token"];
const KB = 1024;
/** The home page also loads three.js for its 3D hero, after the first paint. */
const HOME_SCRIPT_BYTES = 410 * KB;
/**
 * Everything a page downloads. The home page adds three.js, and /works a cover picture for each
 * project: 1,320 KB on the CI runner, 880 to 1,170 KB on a Mac (the pictures load as the page scrolls).
 */
const TRANSFER_BYTES: Record<string, number> = { "/": 960 * KB, "/works": 1_500 * KB };
const BUDGET = {
  scriptBytes: 340 * KB,
  styleBytes: 36 * KB,
  transferBytes: 640 * KB,
  documentBytes: 90 * KB,
  requests: 110,
  elements: 5_000,
  firstByteMs: 800,
  largestPaintMs: 2_500,
  // Wide on purpose: a shared CI machine is slow and uneven. It catches a page that locks for a second, not a small rise.
  blockingMs: 1_000,
  layoutShift: 0.1,
};

/** Keeps each result where a person looks: the test's annotations, the log, and the job's summary on GitHub. */
function note(line: string) {
  test.info().annotations.push({ type: "measured", description: line });
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- ${line}\n`);
}

async function measure(page: Page, path: string) {
  await page.addInitScript(() => {
    const seen = { paint: 0, shift: 0, blocking: 0 };
    (window as unknown as { __perf: typeof seen }).__perf = seen;
    new PerformanceObserver((list) => { for (const entry of list.getEntries()) seen.paint = entry.startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) if (!entry.hadRecentInput) seen.shift += entry.value;
    }).observe({ type: "layout-shift", buffered: true });
    // Total blocking time: the part of each long task past 50 ms, when the page cannot answer a tap.
    new PerformanceObserver((list) => { for (const entry of list.getEntries()) seen.blocking += entry.duration - 50; }).observe({ type: "longtask", buffered: true });
  });
  await page.goto(path, { waitUntil: "load" });
  await page.waitForTimeout(1_000); // late images and lazy chunks land here
  const seen = await page.evaluate(() => {
    const resources = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
    const bytes = (ending: string) => resources.filter((entry) => new URL(entry.name).pathname.endsWith(ending)).reduce((sum, entry) => sum + entry.encodedBodySize, 0);
    const [document_] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
    const { paint, shift, blocking } = (window as unknown as { __perf: { paint: number; shift: number; blocking: number } }).__perf;
    return {
      scriptBytes: bytes(".js"),
      styleBytes: bytes(".css"),
      transferBytes: document_.encodedBodySize + resources.reduce((sum, entry) => sum + entry.encodedBodySize, 0),
      documentBytes: document_.encodedBodySize,
      requests: resources.length + 1,
      elements: document.querySelectorAll("*").length,
      firstByteMs: Math.round(document_.responseStart),
      largestPaintMs: Math.round(paint),
      blockingMs: Math.round(blocking),
      layoutShift: Number(shift.toFixed(3)),
    };
  });
  note(`${path} ${JSON.stringify(seen)}`);
  return seen;
}

function within(seen: Awaited<ReturnType<typeof measure>>, budget: typeof BUDGET) {
  expect(seen.scriptBytes, "the page loaded scripts").toBeGreaterThan(0);
  expect(seen.largestPaintMs, "a largest paint was seen").toBeGreaterThan(0);
  for (const key of Object.keys(budget) as (keyof typeof BUDGET)[]) expect.soft(seen[key], key).toBeLessThanOrEqual(budget[key]);
}

for (const path of PAGES) {
  test(`${path} stays inside its budget`, async ({ page }) => {
    within(await measure(page, path), { ...BUDGET, scriptBytes: path === "/" ? HOME_SCRIPT_BYTES : BUDGET.scriptBytes, transferBytes: TRANSFER_BYTES[path] ?? BUDGET.transferBytes });
  });
}

test("the first project page stays inside its budget", async ({ page }) => {
  await page.goto("/works");
  const href = await page.locator('main a[href^="/works/"]').first().getAttribute("href");
  within(await measure(page, href!), BUDGET);
});

// A phone is the slow case: a small screen and a processor four times slower than the test machine's.
// The limit is Google's "needs improvement" line, because the slowdown also covers the server here.
test("the home page paints on a slow phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const seen = await measure(page, "/");
  expect(seen.largestPaintMs).toBeGreaterThan(0);
  expect.soft(seen.largestPaintMs, "largestPaintMs").toBeLessThanOrEqual(4_000);
  expect.soft(seen.layoutShift, "layoutShift").toBeLessThanOrEqual(BUDGET.layoutShift);
});

test("pages are compressed and build files are cached for good", async ({ page, request }) => {
  const document_ = await request.get("/", { headers: { "accept-encoding": "gzip, br" } });
  expect(document_.headers()["content-encoding"]).toMatch(/gzip|br/);
  await page.goto("/");
  const script = await page.locator('script[src^="/_next/static/"]').first().getAttribute("src");
  const file = await request.get(script!, { headers: { "accept-encoding": "gzip, br" } });
  expect(file.headers()["cache-control"]).toContain("immutable");
  expect(file.headers()["content-encoding"]).toMatch(/gzip|br/);
});

/** `visitors` ask for `total` pages between them, each as fast as the server answers. */
async function load(request: APIRequestContext, name: string, pick: (index: number) => string, visitors: number, total: number, expected = 200) {
  const times: number[] = [];
  const failed: string[] = [];
  let next = 0;
  const visitor = async () => {
    while (next < total) {
      const path = pick(next++);
      const start = performance.now();
      // A dropped connection is a failed request, not a crashed test.
      const response = await request.get(path).catch((error: Error) => error);
      times.push(performance.now() - start);
      if (response instanceof Error) failed.push(`${path} ${response.message.split("\n")[0]}`);
      else {
        if (response.status() !== expected) failed.push(`${path} ${response.status()}`);
        await response.dispose();
      }
    }
  };
  const start = performance.now();
  await Promise.all(Array.from({ length: visitors }, visitor));
  const perSecond = Math.round((total * 1_000) / (performance.now() - start));
  const sorted = [...times].sort((a, b) => a - b);
  const result = { failed, times, median: Math.round(sorted[sorted.length >> 1]), p95: Math.round(sorted[Math.floor(sorted.length * 0.95)]), perSecond };
  note(`${name}: ${total} requests from ${visitors} visitors, median ${result.median} ms, p95 ${result.p95} ms, ${perSecond} a second, ${failed.length} failed`);
  return result;
}
const from = (paths: string[]) => (index: number) => paths[index % paths.length];

test.describe("load", () => {
  test.describe.configure({ timeout: 180_000 });

  test("400 requests from 20 visitors at once all succeed, 95% within a second", async ({ request }) => {
    const burst = await load(request, "pages", from(PAGES), 20, 400);
    expect(burst.failed).toEqual([]);
    expect(burst.p95).toBeLessThan(1_000);
  });

  test("the feeds and the content API take the same burst", async ({ request }) => {
    const burst = await load(request, "feeds and API", from(FILES), 20, 400);
    expect(burst.failed).toEqual([]);
    expect(burst.p95).toBeLessThan(1_000);
  });

  // Each address is new, so no cache can answer. An unknown post or project is rendered in full before it is
  // a 404 (Cache Components has no dynamicParams), so those two are the most a visitor can cost the server.
  test("a flood of addresses that do not exist gets 404s, never an error", async ({ request }) => {
    const stamp = Date.now().toString(36);
    for (const prefix of ["/none", "/updates/none", "/works/none"]) {
      const flood = await load(request, `misses under ${prefix}`, (index) => `${prefix}-${stamp}-${index}`, 20, 120, 404);
      expect(flood.failed, prefix).toEqual([]);
    }
    // No time limit on the flood itself: it is slow by design. What must hold is that real pages come back at once.
    const after = await load(request, "pages after the misses", from(PAGES), 5, 40);
    expect(after.failed).toEqual([]);
    expect(after.p95).toBeLessThan(1_000);
  });

  test("more visitors slow the site down, but no request fails", async ({ request }) => {
    for (const visitors of [10, 25, 50, 100]) {
      const step = await load(request, `ramp ${visitors}`, from([...PAGES, ...FILES]), visitors, visitors * 8);
      expect(step.failed, `${visitors} visitors`).toEqual([]);
      expect(step.p95, `${visitors} visitors`).toBeLessThan(5_000); // one process on a shared machine: 1.8 to 3 s measured at 100
    }
    // After the peak the server is itself again.
    const start = performance.now();
    expect((await request.get("/api/health")).status()).toBe(200);
    expect(performance.now() - start).toBeLessThan(1_000);
  });

  // A leak or a queue that only grows shows as requests that get slower over time.
  test("a steady load does not get slower", async ({ request }) => {
    const steady = await load(request, "steady", from([...PAGES, ...FILES]), 10, 3_000);
    expect(steady.failed).toEqual([]);
    const p95 = (times: number[]) => [...times].sort((a, b) => a - b)[Math.floor(times.length * 0.95)];
    const third = Math.floor(steady.times.length / 3);
    const [first, last] = [p95(steady.times.slice(0, third)), p95(steady.times.slice(-third))];
    note(`steady: p95 ${Math.round(first)} ms in the first third, ${Math.round(last)} ms in the last`);
    expect(last).toBeLessThan(first * 2 + 100);
  });
});

/**
 * Long and heavy runs, off unless asked for: E2E_SOAK_MINUTES=20 runs them (the weekly
 * workflow, .github/workflows/deep.yml). Soak looks for a server that slows down or
 * starts failing with time (a leak); stress looks for the load at which it stops coping.
 */
const SOAK_MINUTES = Number(process.env.E2E_SOAK_MINUTES || 0);

test.describe("soak and stress", () => {
  test.skip(SOAK_MINUTES <= 0, "set E2E_SOAK_MINUTES to run");
  test.describe.configure({ timeout: (SOAK_MINUTES + 10) * 60_000 });

  test("soak: the same load for minutes on end stays as fast as it started", async ({ request }) => {
    const p95s: number[] = [];
    const end = Date.now() + SOAK_MINUTES * 60_000;
    for (let round = 1; Date.now() < end; round++) {
      const result = await load(request, `soak round ${round}`, from([...PAGES, ...FILES]), 10, 1_000);
      expect(result.failed, `round ${round}`).toEqual([]);
      p95s.push(result.p95);
    }
    note(`soak: ${p95s.length} rounds in ${SOAK_MINUTES} min, p95 ${p95s[0]} ms first, ${p95s.at(-1)} ms last, ${Math.max(...p95s)} ms worst`);
    expect(p95s.at(-1)!).toBeLessThan(p95s[0] * 2 + 100);
  });

  test("stress: more and more visitors until it fails, then it recovers", async ({ request }) => {
    let limit = "none found up to 800 visitors";
    for (const visitors of [100, 200, 400, 800]) {
      const result = await load(request, `stress ${visitors}`, from(PAGES), visitors, visitors * 5);
      // The first level is the ramp test's top level, which must hold.
      if (visitors === 100) expect(result.failed).toEqual([]);
      if (result.failed.length > 0 || result.p95 > 10_000) {
        limit = `${visitors} visitors (${result.failed.length} failed, p95 ${result.p95} ms)`;
        break;
      }
    }
    note(`stress: first level that did not cope: ${limit}`);
    await expect.poll(async () => (await request.get("/api/health")).status(), { timeout: 30_000 }).toBe(200);
    const after = await load(request, "pages after the stress", from(PAGES), 5, 50);
    expect(after.failed).toEqual([]);
    expect(after.p95).toBeLessThan(1_000);
  });
});
