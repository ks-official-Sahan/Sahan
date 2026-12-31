import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, statSync, writeFileSync } from "node:fs";

import { E2E_USERS } from "./data";
import { adminEnv, unlock } from "./helpers";
import { expect, test } from "./test";

/**
 * Failure injection: the database goes away while the site is serving, then comes back.
 * `pnpm e2e:local` runs Postgres behind a WebSocket proxy in Docker (e2e/compose.yaml);
 * stopping the proxy cuts every connection the same way a database outage does, and
 * keeps the rows. Skipped on the PGlite fallback, which has no container to stop.
 *
 * Own suite (E2E_SUITE=chaos), one worker: no other spec may run while the database is down.
 */

const compose = (...args: string[]) => execFileSync("docker", ["compose", "-f", "e2e/compose.yaml", ...args], { stdio: "pipe" }).toString();
const docker = (() => {
  try {
    return compose("ps", "--services", "--status", "running").includes("wsproxy");
  } catch {
    return false;
  }
})();

// scripts/e2e-local.mjs fails a run whose server logged an error. The outage errors are wanted, so both ends of
// the outage are marked as sizes of the server log, and only that stretch is left out.
const logSize = () => (existsSync(".tmp-e2e/server.log") ? statSync(".tmp-e2e/server.log").size : 0);

/** Text that would tell a visitor how the server is built. */
const LEAK = /PrismaClient|node_modules|DATABASE_URL|ECONNREFUSED|\bat (async )?[\w.]+ \(|postgres(ql)?:\/\//i;
const STATIC_PAGES = ["/terms", "/privacy", "/cookies", "/refunds"];
const DATA_PAGES = ["/", "/about", "/works", "/updates", "/contact", "/feedback"];

test.describe.configure({ mode: "serial", timeout: 120_000 });
test.skip(!docker, "needs the Docker database of pnpm e2e:local");

test.afterAll(() => {
  if (docker) compose("start", "wsproxy");
});

test("with the database unreachable, the site still answers and leaks nothing", async ({ request }) => {
  // Fill the caches first, as a site that has had visitors.
  for (const path of [...STATIC_PAGES, ...DATA_PAGES]) expect((await request.get(path)).status(), path).toBe(200);
  writeFileSync(".tmp-e2e/chaos-window", String(logSize()));
  compose("stop", "wsproxy");

  expect((await request.get("/api/health")).status()).toBe(200);
  for (const path of [...STATIC_PAGES, ...DATA_PAGES]) {
    const response = await request.get(path, { timeout: 20_000 });
    expect(response.status(), `${path} is served from the cache`).toBe(200);
    expect(await response.text(), path).not.toMatch(LEAK);
  }

  // Never cached: these must fail as a plain refusal, quickly, with no detail.
  const fresh = [
    await request.get("/api/content/v1/posts?limit=3", { timeout: 20_000 }),
    await request.post("/api/contact", { data: { name: "Chaos", email: "chaos@example.com", message: "Is anyone there?" }, timeout: 20_000 }),
    await request.get("/api/cron/monitors", { timeout: 20_000 }),
  ];
  expect(fresh[0].status(), "the content API says it is unavailable").toBe(503);
  for (const response of fresh) {
    const where = `${response.url()} ${response.status()}`;
    expect(response.status(), where).not.toBe(500);
    expect(await response.text(), where).not.toMatch(LEAK);
  }

  // The hidden admin stays hidden: an outage must not turn the 404 into an error page.
  expect((await request.get("/admin", { timeout: 20_000 })).status()).toBe(404);
});

test("signing in with the database unreachable says so instead of crashing", async ({ page }) => {
  compose("start", "wsproxy");
  await unlock(page);
  compose("stop", "wsproxy");
  await page.locator('input[name="email"]').fill(E2E_USERS.owner.email);
  await page.locator('input[name="password"]').fill(adminEnv().password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "The database is not answering" })).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('input[name="email"]')).toHaveValue(E2E_USERS.owner.email);
});

test("when the database is back, the site reads it again without a restart", async ({ request }) => {
  compose("start", "wsproxy");
  // A new limit is a new cache key, so this answer comes from the database.
  await expect.poll(async () => (await request.get("/api/content/v1/posts?limit=7", { timeout: 20_000 })).status(), { timeout: 60_000 }).toBe(200);
  for (const path of DATA_PAGES) expect((await request.get(path)).status(), path).toBe(200);
  appendFileSync(".tmp-e2e/chaos-window", ` ${logSize()}`);
});
