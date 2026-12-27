// Every page of the site and the admin with demo data or worst-case data, behind a switch:
//   node --conditions=react-server --import tsx scripts/break-ui.mts [--skip-compile] [demo worst empty one huge]
//   then open http://localhost:3200/?data=worst (or /admin, already signed in as the owner).
//   --test runs e2e/worst-case.spec.ts against the datasets instead, then exits (pnpm e2e:worst).
//
// Local only: it binds to loopback, and nothing in the app knows about it. Each dataset
// gets its own in-memory database (scripts/e2e-pglite.mjs), its own prerendered pages and
// its own server; a small proxy picks one by ?data= (kept in a cookie) and adds the switch.
// Like scripts/e2e-local.mjs it blanks every variable of .env.local first, so no step can
// reach the live database, mail, media or AI. Ctrl-C removes everything.
// Work directory: .tmp-e2e/break-ui (git-ignored). `next build` writes .next, so stop any
// `next start` of this checkout first.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer, request, type IncomingHttpHeaders } from "node:http";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const DATASETS = { demo: "Demo data", worst: "Worst case", empty: "Empty", one: "One", huge: "1,284 rows" } as const;
type Dataset = keyof typeof DATASETS;
const ALL = Object.keys(DATASETS) as Dataset[];
const args = process.argv.slice(2);
const wanted = ALL.filter((name) => args.includes(name));
const active = wanted.length ? wanted : ALL;

const PORT = 3200;
const ORIGIN = `http://localhost:${PORT}`;
const ROOT = resolve(".tmp-e2e/break-ui");
const at = (name: Dataset, base: number) => base + ALL.indexOf(name);

const envKeys = (file: string) => (existsSync(file) ? [...readFileSync(file, "utf8").matchAll(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/gm)].map((m) => m[1]) : []);
const secret = () => randomBytes(24).toString("hex");
const base: NodeJS.ProcessEnv = {
  ...process.env,
  ...Object.fromEntries([...envKeys(".env.local"), ...envKeys(".env.example"), "VERCEL_ENV", "DIRECT_DATABASE_URL"].map((key) => [key, ""])),
  NODE_OPTIONS: `--import=${pathToFileURL(resolve("scripts/e2e-offline.mjs"))}`, MIGRATE_ON_BUILD: "false", QSTASH_SYNC: "false", SITE_URL: ORIGIN, AUTH_URL: ORIGIN, NEXT_PUBLIC_BASE_URL: ORIGIN, AUTH_TRUST_HOST: "true", TRUSTED_PROXY_HOPS: "1",
  ADMIN_UNLOCK_PATH: "/e2e-unlock-form", ENABLE_BLOG_AI: "true", ENABLE_CHATBOT: "true",
  ...Object.fromEntries(["AUTH_SECRET", "INTERNAL_SIGNING_SECRET", "MEDIA_SIGNING_SECRET", "ADMIN_LOGIN_UNLOCK_SECRET", "CRON_SECRET", "AI_CREDENTIALS_KEY", "MEDIA_CREDENTIALS_KEY", "AI_CREDENTIALS_KEY_PREVIOUS", "E2E_PASSWORD"].map((key) => [key, secret()])),
  E2E_TOTP_SECRET: Array.from(randomBytes(32), (byte) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[byte % 32]).join(""),
};
delete (base as Record<string, string | undefined>).NODE_ENV;
const envOf = (name: Dataset): NodeJS.ProcessEnv => ({
  ...base,
  BREAK_DATA: name,
  E2E_PG_PORT: String(at(name, 55001)),
  E2E_WS_PORT: String(at(name, 55101)),
  DATABASE_URL: `postgresql://e2e:e2e@127.0.0.1:${at(name, 55001)}/e2e?schema=sahan_test`,
  NEON_WS_PROXY: `127.0.0.1:${at(name, 55101)}`,
});

const children: ChildProcess[] = [];
const NEXT = resolve("node_modules/next/dist/bin/next");
const TS = ["--conditions=react-server", "--import", "tsx"];

function start(name: Dataset, command: string[], cwd = process.cwd()) {
  const out = openSync(`${ROOT}/${name}.log`, "a");
  const child = spawn(command[0], command.slice(1), { cwd, env: envOf(name), stdio: ["ignore", out, out] });
  children.push(child);
  return child;
}
function step(name: Dataset, command: string[], cwd?: string) {
  return new Promise<void>((done, fail) =>
    start(name, command, cwd).on("exit", (code) => (code === 0 ? done() : fail(new Error(`${name}: ${command.slice(0, 6).join(" ")} failed, see ${ROOT}/${name}.log`)))),
  );
}
async function until(check: () => boolean | Promise<boolean>, what: string) {
  for (let i = 0; i < 240; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`${what} did not start`);
}

/** The checkout by links, with a copy of the compiled .next that this dataset's pages are generated into. */
function workDir(name: Dataset) {
  const dir = `${ROOT}/${name}`;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const entry of readdirSync(".")) if (!entry.startsWith(".")) symlinkSync(resolve(entry), `${dir}/${entry}`);
  // -c clones on APFS; other systems copy.
  const copied = spawnSync("cp", [process.platform === "darwin" ? "-Rc" : "-R", ".next", `${dir}/.next`]);
  if (copied.status !== 0) throw new Error(`Could not copy .next for ${name}`);
  return dir;
}

async function prepare(name: Dataset) {
  const log = `${ROOT}/${name}.log`;
  writeFileSync(log, "");
  start(name, ["node", "scripts/e2e-pglite.mjs"]);
  await until(() => readFileSync(log, "utf8").includes("ready\n"), `${name} database`);
  await step(name, ["node", "node_modules/prisma/build/index.js", "migrate", "deploy"]);
  await step(name, ["node", ...TS, "prisma/seed.ts"]);
  if (name === "demo") await step(name, ["node", ...TS, "prisma/seed-collections.ts"]);
  await step(name, ["node", ...TS, "e2e/fixtures.ts"]);
  if (name !== "demo") await step(name, ["node", ...TS, "e2e/worst-case.ts"]);
  const dir = workDir(name);
  await step(name, ["node", NEXT, "build", "--experimental-build-mode", "generate"], dir);
  start(name, ["node", NEXT, "start", "-p", String(at(name, 3201)), "-H", "127.0.0.1"], dir);
  await until(() => fetch(`http://127.0.0.1:${at(name, 3201)}/robots.txt`).then((r) => r.ok, () => false), `${name} server`);
}

/** Owner cookies per dataset, so the switch keeps you signed in. */
const signedIn = new Map<Dataset, string>();
async function signInOwner(name: Dataset) {
  Object.assign(process.env, { ADMIN_UNLOCK_PATH: base.ADMIN_UNLOCK_PATH, ADMIN_LOGIN_UNLOCK_SECRET: base.ADMIN_LOGIN_UNLOCK_SECRET, E2E_PASSWORD: base.E2E_PASSWORD });
  const { chromium } = await import("@playwright/test");
  const { signIn } = await import("../e2e/helpers");
  const browser = await chromium.launch({ channel: existsSync(chromium.executablePath()) ? undefined : "chrome" });
  try {
    const context = await browser.newContext({ baseURL: ORIGIN, extraHTTPHeaders: { "x-break-data": name } });
    await signIn(await context.newPage(), "owner@e2e.test", base.E2E_TOTP_SECRET);
    signedIn.set(name, (await context.cookies()).map((cookie) => `${cookie.name}=${cookie.value}`).join("; "));
  } finally {
    await browser.close();
  }
}

// Images no form would refuse: a panorama, a very tall one, and addresses that answer 404.
const svg = (w: number, h: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="#7c8a99"/><circle cx="${w / 2}" cy="${h / 2}" r="${Math.min(w, h) / 2}" fill="#e8b04a"/></svg>`;
const FILES: Record<string, string> = { "/__break/wide.svg": svg(4000, 200), "/__break/tall.svg": svg(200, 4000) };

const switcher = (current: Dataset) => `<script>addEventListener("load",()=>setTimeout(()=>{const n=document.createElement("nav");n.id="break-ui";n.setAttribute("aria-label","Test data");n.style.cssText="position:fixed;z-index:2147483647;left:50%;bottom:8px;transform:translateX(-50%);display:flex;gap:2px;padding:3px;border-radius:999px;background:#d4d4d8;font:500 12px/1 system-ui;white-space:nowrap";for(const [id,label] of ${JSON.stringify(active.map((id) => [id, DATASETS[id]]))}){const a=document.createElement("a");const u=new URL(location.href);u.searchParams.set("data",id);a.href=u;a.textContent=label;a.style.cssText="padding:7px 10px;border-radius:999px;color:#18181b;text-decoration:none"+(id===${JSON.stringify(current)}?";background:#fff":"");if(id===${JSON.stringify(current)})a.setAttribute("aria-current","true");n.append(a)}document.documentElement.append(n)},300))</script>`;

const isDataset = (value: unknown): value is Dataset => active.includes(value as Dataset);
const proxy = createServer((req, res) => {
  const url = new URL(req.url ?? "/", ORIGIN);
  if (FILES[url.pathname]) return void res.writeHead(200, { "content-type": "image/svg+xml" }).end(FILES[url.pathname]);
  if (url.pathname.startsWith("/__break/")) return void res.writeHead(404).end();
  const jar = (req.headers.cookie ?? "").split("; ").filter(Boolean);
  const asked = url.searchParams.get("data");
  const header = req.headers["x-break-data"];
  const cookie = jar.find((c) => c.startsWith("break-data="))?.slice(11);
  const name = [header, asked, cookie].find(isDataset) ?? active[0];
  if (isDataset(asked)) url.searchParams.delete("data");
  const headers: IncomingHttpHeaders = { ...req.headers, host: `localhost:${PORT}`, "accept-encoding": "identity" };
  const own = jar.filter((c) => !c.startsWith("break-data="));
  const session = signedIn.get(name);
  // The owner's cookies win over the browser's, which may belong to another dataset.
  const names = new Set((session ?? "").split("; ").map((c) => c.split("=")[0]));
  headers.cookie = [...own.filter((c) => !names.has(c.split("=")[0])), ...(session ? [session] : [])].join("; ");
  const upstream = request({ host: "127.0.0.1", port: at(name, 3201), path: url.pathname + url.search, method: req.method, headers }, (answer) => {
    const out = { ...answer.headers };
    delete out["content-security-policy"]; // the switch is an inline script
    if (!header) out["set-cookie"] = [...(session ? [] : (out["set-cookie"] ?? [])), `break-data=${name}; Path=/; SameSite=Lax`];
    if (!String(out["content-type"]).includes("text/html")) return void (res.writeHead(answer.statusCode ?? 502, out), answer.pipe(res));
    const chunks: Buffer[] = [];
    answer.on("data", (chunk: Buffer) => chunks.push(chunk)).on("end", () => {
      delete out["content-length"];
      delete out["transfer-encoding"];
      res.writeHead(answer.statusCode ?? 502, out).end(Buffer.concat([...chunks, Buffer.from(header ? "" : switcher(name))]));
    });
  });
  upstream.on("error", () => res.headersSent || res.writeHead(502).end("The server for this dataset is not running."));
  req.pipe(upstream);
});

const stop = () => {
  for (const child of children) child.kill("SIGTERM");
  rmSync(ROOT, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
};
process.on("SIGINT", () => (stop(), process.exit(0))).on("SIGTERM", () => (stop(), process.exit(0)));

try {
  mkdirSync(ROOT, { recursive: true });
  if (!args.includes("--skip-compile")) {
    const built = spawnSync("node", [NEXT, "build", "--experimental-build-mode", "compile"], { env: envOf(active[0]), stdio: "inherit" });
    if (built.status !== 0) throw new Error("The compile failed");
  }
  await new Promise<void>((done) => proxy.listen(PORT, "localhost", done));
  // One at a time, in the order asked: each one generates pages with several workers.
  const order = args.filter(isDataset);
  for (const name of order.length ? order : active) {
    try {
      await prepare(name);
      await signInOwner(name);
      console.log(`${DATASETS[name]}: ${ORIGIN}/?data=${name} and ${ORIGIN}/admin?data=${name}`);
    } catch (error) {
      console.error(`${DATASETS[name]} failed: ${error instanceof Error ? error.message : error}`);
    }
  }
  if (args.includes("--test")) {
    const missing = active.filter((name) => !signedIn.has(name));
    if (missing.length) throw new Error(`Not served: ${missing.join(", ")}`);
    const tests = spawn("node", ["node_modules/@playwright/test/cli.js", "test"], { env: { ...base, E2E_BASE_URL: ORIGIN, E2E_SUITE: "worst-case", E2E_DATASETS: active.join(",") }, stdio: "inherit" });
    children.push(tests);
    const code = await new Promise<number>((done) => tests.on("exit", (status) => done(status ?? 1)));
    // Not a log of the sign-in: only what the servers said, kept for the CI artifact.
    for (const name of active) copyFileSync(`${ROOT}/${name}.log`, `.tmp-e2e/break-ui-${name}.log`);
    stop();
    process.exit(code);
  }
  console.log("Ctrl-C stops and removes everything.");
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  stop();
  process.exit(1);
}
