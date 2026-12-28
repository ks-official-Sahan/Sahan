// Full e2e run on this machine against a throwaway database:
//   pnpm e2e:local [-- <playwright args>]   headless, the full suite
//   pnpm e2e:headed [-- e2e/x.spec.ts]     visible Chrome window, one test at a time
//   pnpm e2e:ui                            Playwright UI: pick tests, watch them live, step through
//   pnpm e2e:report                        open the last run's HTML report (a screenshot per test)
//   pnpm e2e:local -- --serve    build, then keep the server up for spec work:
//     set -a; . .tmp-e2e/serve.env; set +a; pnpm exec playwright test e2e/x.spec.ts
//     Ctrl-C tears everything down.
//
// 1. Starts Postgres and Neon's wsproxy in Docker (e2e/compose.yaml, tmpfs, loopback).
//    No Docker, or it fails (or E2E_DB=pglite): in-memory PGlite instead
//    (scripts/e2e-pglite.mjs). SQLite is not an option: the schema is Postgres-only.
// 2. Migrates the `sahan_test` schema, checks for drift, seeds, loads the e2e fixtures.
// 3. Builds the site against that database and runs Playwright on `next start`.
// 4. Always removes the containers and their data. Kept:
//    .tmp-e2e/report (HTML), .tmp-e2e/results (traces, screenshots), .tmp-e2e/run.log.
//
// Every variable from .env.local / .env.example is blanked for the child
// processes (an empty value beats the file in Next, Node's --env-file and
// process.loadEnvFile), so no step can reach the live database, mail, media,
// AI, QStash, Upstash or Turnstile. Only the throwaway values below are set.
// CI runs this same script (.github/workflows/e2e.yml); a manual job there runs
// the suite on a throwaway Neon branch instead.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const PG_PORT = process.env.E2E_PG_PORT ?? "54329";
const WS_PORT = process.env.E2E_WS_PORT ?? "54330";
const APP_PORT = process.env.E2E_PORT ?? "3100";
const AI_PORT = process.env.E2E_AI_PORT ?? "54331";
const COMPOSE = ["compose", "-f", "e2e/compose.yaml"];
const args = process.argv.slice(2).filter((arg) => arg !== "--");
const serve = args.includes("--serve");
const playwrightArgs = args.filter((arg) => arg !== "--serve");
// Read once: the same value picks the Playwright projects and decides how the server log is judged.
const SUITE = process.env.E2E_SUITE ?? "";

mkdirSync(".tmp-e2e", { recursive: true });
// One run at a time: runs share the Docker project, port and .tmp-e2e, so a second
// one would wipe the first one's sign-ins and its teardown would drop the database.
const LOCK = ".tmp-e2e/run.lock";
const holder = existsSync(LOCK) ? Number(readFileSync(LOCK, "utf8")) : 0;
if (holder && isAlive(holder)) {
  console.error(`Another e2e run (pid ${holder}) is using the database and port ${APP_PORT}. Stop it first.`);
  process.exit(1);
}
writeFileSync(LOCK, String(process.pid));

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

// Saved sign-ins belong to the previous run's database and unlock secret; a killed run never reached its cleanup.
rmSync(".tmp-e2e/state", { recursive: true, force: true });
// Synchronous writes: every step below blocks the event loop (spawnSync), so a
// stream would only flush at exit and lose the log of a killed run.
const LOG = ".tmp-e2e/run.log";
writeFileSync(LOG, "");
const logFile = { write: (text) => appendFileSync(LOG, text) };

function envKeys(file) {
  if (!existsSync(file)) return [];
  return [...readFileSync(file, "utf8").matchAll(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/gm)].map((m) => m[1]);
}

const secret = () => randomBytes(24).toString("hex");
// 20 random bytes in base32 (32 characters, no padding): an authenticator-app secret.
const totpSecret = () => {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const byte of randomBytes(20)) bits += byte.toString(2).padStart(8, "0");
  return bits.match(/.{5}/g).map((chunk) => alphabet[parseInt(chunk, 2)]).join("");
};
const blanked = Object.fromEntries(
  [...envKeys(".env.local"), ...envKeys(".env.example"), "VERCEL_ENV", "DIRECT_DATABASE_URL"].map((key) => [key, ""])
);

const env = {
  ...process.env,
  ...blanked,
  NODE_ENV: "production",
  // GitHub answers from a file on this machine: its real API rate-limits shared CI addresses.
  NODE_OPTIONS: `--import=${new URL("./e2e-offline.mjs", import.meta.url)}`,
  CI: process.env.CI ?? "",
  DATABASE_URL: `postgresql://e2e:e2e@127.0.0.1:${PG_PORT}/e2e?schema=sahan_test`,
  NEON_WS_PROXY: `127.0.0.1:${WS_PORT}`,
  MIGRATE_ON_BUILD: "false",
  QSTASH_SYNC: "false",
  E2E_PORT: APP_PORT,
  // After `blanked`, which would empty it when .env.local names it.
  E2E_SUITE: SUITE,
  SITE_URL: `http://localhost:${APP_PORT}`,
  AUTH_URL: `http://localhost:${APP_PORT}`,
  NEXT_PUBLIC_BASE_URL: `http://localhost:${APP_PORT}`,
  AUTH_TRUST_HOST: "true",
  // e2e/test.ts sends one x-forwarded-for address per test.
  TRUSTED_PROXY_HOPS: "1",
  ADMIN_UNLOCK_PATH: "/e2e-unlock-form",
  AUTH_SECRET: secret(),
  INTERNAL_SIGNING_SECRET: secret(),
  MEDIA_SIGNING_SECRET: secret(),
  ADMIN_LOGIN_UNLOCK_SECRET: secret(),
  CRON_SECRET: secret(),
  // Throwaway: seals the saved provider credentials of this run only (lib/ai/credentials).
  AI_CREDENTIALS_KEY: secret(),
  // Media accounts can be saved in e2e; nothing real is sealed with this key.
  MEDIA_CREDENTIALS_KEY: secret(),
  // Throwaway previous key: e2e/fixtures.ts seals one saved credential with it, so Re-encrypt has a row to reseal.
  AI_CREDENTIALS_KEY_PREVIOUS: secret(),
  // The blog AI specs stub every AI route in the browser; the switch itself starts on. No provider key exists here.
  ENABLE_BLOG_AI: "true",
  // The chatbot answers from a stand-in model on this machine (scripts/e2e-chat-model.mjs). Blog uses only the fixtures' saved OpenRouter credential (a fake one).
  ENABLE_CHATBOT: "true",
  AI_CUSTOM_BASE_URL: `http://127.0.0.1:${AI_PORT}/v1`,
  AI_CUSTOM_MODEL: "e2e-chat",
  AI_CUSTOM_FREE: "true",
  AI_PROVIDER_ORDER_CHAT: "custom",
  AI_PROVIDER_ORDER_BLOG: "openrouter",
  E2E_PASSWORD: `E2e-${secret()}`,
  E2E_TOTP_SECRET: totpSecret(),
};
// `pnpm build` sets NODE_ENV itself; seeds and fixtures run as plain scripts.
delete env.NODE_ENV;

function run(label, command, args, { allowFail = false } = {}) {
  const line = `\n=== ${label}: ${command} ${args.join(" ")}\n`;
  process.stdout.write(line);
  logFile.write(line);
  const result = spawnSync(command, args, { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 });
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  logFile.write(output);
  if (result.status !== 0 && !allowFail) {
    process.stdout.write(output.split("\n").slice(-60).join("\n"));
    throw new Error(`${label} failed (exit ${result.status})`);
  }
  return result.status ?? 1;
}

function runLive(label, command, args) {
  const line = `\n=== ${label}: ${command} ${args.join(" ")}\n`;
  process.stdout.write(line);
  logFile.write(line);
  return spawnSync(command, args, { env, stdio: "inherit" }).status ?? 1;
}

const SERVER_LOG = ".tmp-e2e/server.log";

/** Error lines of the app's JSON log and of Next's own `⨯` error output. */
function serverErrors(log) {
  return log.split("\n").filter((line) => line.includes('"level":"error"') || /^\s*⨯ /.test(line));
}

const CHAOS_WINDOW = ".tmp-e2e/chaos-window";

/** The server log without what was written while the chaos suite had the database stopped (e2e/chaos.spec.ts marks both ends). */
function judgedLog() {
  const log = readFileSync(SERVER_LOG);
  if (SUITE !== "chaos" || !existsSync(CHAOS_WINDOW)) return log.toString();
  const [start, end] = readFileSync(CHAOS_WINDOW, "utf8").split(" ").map(Number);
  // No end mark: the database never came back, so everything after the stop belongs to the outage.
  return Buffer.concat([log.subarray(0, start), end ? log.subarray(end) : Buffer.alloc(0)]).toString();
}

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// Starts the PGlite fallback as a child process (the steps below block this
// one) and waits for its "ready" line, which it writes to the run log.
function startPglite() {
  const line = "\n=== database: PGlite (scripts/e2e-pglite.mjs)\n";
  process.stdout.write(line);
  logFile.write(line);
  const out = openSync(LOG, "a");
  const child = spawn("node", ["scripts/e2e-pglite.mjs"], { env, stdio: ["ignore", out, out] });
  for (let waited = 0; !readFileSync(LOG, "utf8").includes("\nready\n"); waited += 250) {
    if (child.exitCode !== null || waited > 30_000) throw new Error("PGlite did not start");
    sleep(250);
  }
  return child;
}

// Ctrl-C or a kill reaches the whole process group: let the running step exit,
// then tear down in `finally` instead of leaving containers behind.
process.on("SIGINT", () => {}).on("SIGTERM", () => {});

let exitCode = 1;
let docker = false;
let pglite;
let chatModel;
try {
  if (process.env.E2E_DB !== "pglite") {
    docker = run("docker up", "docker", [...COMPOSE, "up", "-d", "--wait"], { allowFail: true }) === 0;
    if (!docker) {
      run("docker cleanup", "docker", [...COMPOSE, "down", "-v", "--remove-orphans"], { allowFail: true });
      console.log("Docker unavailable or failed; falling back to PGlite.");
    }
  }
  if (!docker) pglite = startPglite();
  run("migrate", "pnpm", ["exec", "prisma", "migrate", "deploy"]);
  run("drift check", "pnpm", ["exec", "prisma", "migrate", "diff", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"]);
  run("seed", "pnpm", ["db:seed"]);
  // The works collections production holds, so every works list and detail page has rows.
  run("seed collections", "pnpm", ["db:seed-collections"]);
  run("fixtures", "pnpm", ["e2e:fixtures"]);
  run("build", "pnpm", ["build"]);
  chatModel = spawn("node", ["scripts/e2e-chat-model.mjs", AI_PORT], { stdio: "inherit" });
  if (serve) {
    // Only what a spec run needs to attach; throwaway values for a loopback server.
    const keys = ["ADMIN_UNLOCK_PATH", "ADMIN_LOGIN_UNLOCK_SECRET", "E2E_PASSWORD", "E2E_TOTP_SECRET", "CRON_SECRET", "DATABASE_URL", "NEON_WS_PROXY", "AUTH_SECRET", "INTERNAL_SIGNING_SECRET"];
    const lines = keys.map((key) => `${key}='${env[key]}'`);
    lines.push(`E2E_BASE_URL='http://localhost:${APP_PORT}'`);
    writeFileSync(".tmp-e2e/serve.env", `${lines.join("\n")}\n`, { mode: 0o600 });
    console.log(`\nServing http://localhost:${APP_PORT}. Attach: set -a; . .tmp-e2e/serve.env; set +a; pnpm exec playwright test <spec>`);
    exitCode = runLive("serve", "node", ["node_modules/next/dist/bin/next", "start", "-p", APP_PORT]);
    exitCode = 0;
  } else {
    rmSync(SERVER_LOG, { force: true });
    rmSync(CHAOS_WINDOW, { force: true });
    exitCode = runLive("playwright", "pnpm", ["exec", "playwright", "test", ...playwrightArgs]);
    // A test can pass while the server behind it failed (an error after the
    // response, a broken cron step). Any error the app logged fails the run.
    // The chaos suite stops the database on purpose: errors from that stretch are the test, any other still fails the run.
    const errors = existsSync(SERVER_LOG) ? serverErrors(judgedLog()) : [];
    if (errors.length > 0) {
      console.error(`\nThe server logged ${errors.length} error(s) during the run (${SERVER_LOG}):\n${errors.slice(0, 20).join("\n")}`);
      exitCode = 1;
    }
  }
} catch (error) {
  console.error(`\n${error instanceof Error ? error.message : error}. Full log: .tmp-e2e/run.log`);
} finally {
  if (docker) run("docker down", "docker", [...COMPOSE, "down", "-v", "--remove-orphans"], { allowFail: true });
  pglite?.kill("SIGTERM");
  chatModel?.kill("SIGTERM");
  // Signed-in sessions and secrets of the deleted database.
  rmSync(".tmp-e2e/state", { recursive: true, force: true });
  rmSync(".tmp-e2e/serve.env", { force: true });
  rmSync(LOCK, { force: true });
  console.log(`\ne2e ${exitCode === 0 ? "passed" : "FAILED"}. Report: pnpm e2e:report (.tmp-e2e/report), log: .tmp-e2e/run.log`);
}
process.exitCode = exitCode;
