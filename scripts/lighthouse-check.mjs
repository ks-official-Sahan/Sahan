#!/usr/bin/env node
/**
 * Lighthouse on the main public pages, with a floor per category.
 *
 *   node scripts/lighthouse-check.mjs http://localhost:3100
 *
 * Accessibility, best practices and SEO must stay at or above 95 (all were 100 when this
 * was written). The performance score is printed, with a low floor only: it swings with the
 * machine, and the real budgets are in e2e/performance.spec.ts. Weekly in CI
 * (.github/workflows/deep.yml). Lighthouse is fetched by npx at a pinned version, so it is
 * not a dependency of the site. Needs Chrome (CHROME_PATH when it is not found).
 */
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";

const VERSION = "13.9.1";
const PAGES = ["/", "/about", "/works", "/updates", "/contact"];
const FLOOR = { accessibility: 95, "best-practices": 95, seo: 95, performance: 40 };

const origin = (process.argv[2] ?? "http://localhost:3100").replace(/\/$/, "");
mkdirSync(".tmp-e2e/lighthouse", { recursive: true });

const failures = [];
const lines = [];
for (const path of PAGES) {
  const out = `.tmp-e2e/lighthouse/${path === "/" ? "home" : path.slice(1)}.json`;
  const args = ["--yes", `lighthouse@${VERSION}`, origin + path, "--chrome-flags=--headless=new --no-sandbox", `--only-categories=${Object.keys(FLOOR).join(",")}`, "--output=json", `--output-path=${out}`, "--quiet"];
  const run = spawnSync("npx", args, { stdio: ["ignore", "ignore", "inherit"] });
  if (run.status !== 0) {
    failures.push(`${path}: Lighthouse did not run`);
    continue;
  }
  const { categories, audits } = JSON.parse(readFileSync(out, "utf8"));
  const scores = Object.keys(FLOOR).map((id) => [id, Math.round(categories[id].score * 100)]);
  lines.push(`${path}: ${scores.map(([id, score]) => `${id} ${score}`).join(", ")}`);
  for (const [id, score] of scores) {
    if (score >= FLOOR[id]) continue;
    const failed = categories[id].auditRefs.filter((ref) => ref.weight > 0 && audits[ref.id].score !== null && audits[ref.id].score < 1).map((ref) => ref.id);
    failures.push(`${path}: ${id} ${score}, floor ${FLOOR[id]} (${failed.slice(0, 6).join(", ")})`);
  }
}

console.log(lines.join("\n"));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Lighthouse\n${lines.map((line) => `- ${line}`).join("\n")}\n`);
if (failures.length) console.error(`\nUnder the floor:\n${failures.join("\n")}`);
process.exit(failures.length ? 1 : 0);
