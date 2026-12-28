import { existsSync } from "node:fs";

import { chromium, defineConfig, devices } from "@playwright/test";

// End-to-end suite (e2e/*.spec.ts) against a production build:
//   pnpm e2e:fixtures && pnpm build && pnpm e2e
// Fixtures go in before the build: the sitemap and post pages are prerendered
// (ISR), so a post added after the build is missing until revalidation.
// The web server below runs `next start` on E2E_PORT (default 3100). It needs
// the same environment as the build (.github/workflows/e2e.yml, scripts/e2e-local.mjs).
// Base URL is localhost, not 127.0.0.1: browsers treat http://localhost as a
// secure context, so the Secure session and unlock cookies are kept.
const port = Number(process.env.E2E_PORT ?? 3100);
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${port}`;
// The bundled Chromium when it is installed (CI), else the installed Google Chrome
// (macOS 13, where Playwright ships no Chromium). E2E_BROWSER_CHANNEL still overrides.
const channel = process.env.E2E_BROWSER_CHANNEL || (existsSync(chromium.executablePath()) ? undefined : "chrome");

const desktop = devices["Desktop Chrome"];
const ALONE = /(global-settings|content|auth-flows|ai-admin|ai-chains|ai-history|ai-strict-limits|ai-writing|ai-topics|ai-topic-schedule|media-chain)\.spec\.ts/;
const A11Y = /(a11y|keyboard-ux|responsive)\.spec\.ts/;
const OWN_PROJECT = /(smoke|performance|worst-case|security|visual|chaos)\.spec\.ts/;

// E2E_SUITE picks the projects. CI gives each suite its own server and job (.github/workflows/e2e.yml).
const SUITES = {
  all: ["setup", "smoke", "chromium", "a11y", "security", "global"],
  functional: ["setup", "chromium"],
  // The specs that change the whole site. Alone on their server in CI, so they need not wait for the rest.
  global: ["setup", "global"],
  a11y: ["setup", "a11y"],
  security: ["setup", "security"],
  smoke: ["smoke"],
  performance: ["smoke", "performance"],
  "worst-case": ["worst-case"], // pnpm e2e:worst
  // The read-only smoke checks again, in the other browser engines and as two phones.
  browsers: ["firefox", "webkit", "phone-chrome", "phone-safari"],
  visual: ["visual"],
  chaos: ["chaos"],
};
const suite = (process.env.E2E_SUITE || "all") as keyof typeof SUITES;
if (!(suite in SUITES)) throw new Error(`E2E_SUITE must be one of ${Object.keys(SUITES).join(", ")}, not "${suite}"`);

export default defineConfig({
  testDir: "e2e",
  outputDir: ".tmp-e2e/results",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  // Locally one `next start` serves every worker. Three workers overloaded it
  // (saves outran their 5 s waits); a failure then also skips the whole
  // "global" project, which depends on "chromium". Two workers plus one retry
  // keeps a slow moment as "flaky" in the report instead of a failed run.
  retries: process.env.CI ? 2 : 1,
  workers: 2,
  reporter: [[process.env.CI ? "github" : "list"], ["html", { outputFolder: ".tmp-e2e/report", open: "never" }]],
  use: {
    baseURL,
    channel,
    // A missing element fails in 15 s with its locator, not at the test timeout.
    actionTimeout: 15_000,
    // Every test's final screen lands in the HTML report (pnpm e2e:report); a failed
    // test keeps a step-by-step trace. No video: Playwright's ffmpeg is missing on macOS 13.
    trace: process.env.CI ? "on-first-retry" : "retain-on-failure",
    screenshot: "on",
  },
  projects: [
    // Signs each role in once and saves the session for the specs that need it.
    { name: "setup", testMatch: /.*\.setup\.ts/, use: desktop },
    { name: "chromium", dependencies: ["setup"], testIgnore: [ALONE, A11Y, OWN_PROJECT], use: desktop },
    // Accessibility, keyboard and every-width checks: read-only, so CI runs them beside the rest.
    { name: "a11y", dependencies: ["setup"], testMatch: A11Y, use: desktop },
    // Site-wide switches (maintenance, features, cache): alone, one worker, after
    // everything else, so no parallel test sees the site in maintenance. Page
    // content too: a /updates render already running when a publish revalidates
    // it is stamped at its end, so it is kept as fresh with the old text.
    // Sign-in failures too: each wrong password costs a cost-12 bcrypt check,
    // and a burst of them beside parallel workers stalls every server action.
    // AI setup too: every save writes one shared row and refuses an older version.
    {
      name: "global",
      dependencies: suite === "global" ? ["setup"] : ["chromium", "a11y", "security"],
      testMatch: ALONE,
      fullyParallel: false,
      workers: 1,
      use: desktop,
    },
    // Attack probes (e2e/security.spec.ts): every request is refused, so they run beside anything.
    { name: "security", dependencies: ["setup"], testMatch: /security\.spec\.ts/, use: desktop },
    // These need no sign-in. The last two need a quiet server or data of their own: only their suite has them.
    { name: "smoke", testMatch: /smoke\.spec\.ts/, use: desktop },
    { name: "performance", dependencies: ["smoke"], testMatch: /performance\.spec\.ts/, fullyParallel: false, workers: 1, use: desktop },
    { name: "worst-case", testMatch: /worst-case\.spec\.ts/, timeout: 90_000, use: desktop },
    // Firefox and WebKit come from Playwright, never from a channel. They do not install on macOS 13: CI runs them.
    { name: "firefox", testMatch: /smoke\.spec\.ts/, use: { ...devices["Desktop Firefox"], channel: undefined } },
    { name: "webkit", testMatch: /smoke\.spec\.ts/, use: { ...devices["Desktop Safari"], channel: undefined } },
    { name: "phone-chrome", testMatch: /smoke\.spec\.ts/, use: devices["Pixel 7"] },
    { name: "phone-safari", testMatch: /smoke\.spec\.ts/, use: { ...devices["iPhone 15"], channel: undefined } },
    // Pictures of each page against the accepted ones (e2e/visual.spec.ts). Kept out of the repository: they differ per system.
    { name: "visual", testMatch: /visual\.spec\.ts/, snapshotPathTemplate: ".tmp-e2e/visual/{arg}{ext}", use: desktop },
    // Stops the database under the running site (e2e/chaos.spec.ts): alone, one worker.
    { name: "chaos", testMatch: /chaos\.spec\.ts/, fullyParallel: false, workers: 1, retries: 0, use: desktop },
  ].filter(({ name }) => SUITES[suite].includes(name)),
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        // The server's output is kept in .tmp-e2e/server.log too: scripts/e2e-local.mjs
        // fails a run whose server logged an error, even when every test passed.
        command: `mkdir -p .tmp-e2e && node node_modules/next/dist/bin/next start -p ${port} 2>&1 | tee .tmp-e2e/server.log`,
        stdout: "pipe",
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
});
