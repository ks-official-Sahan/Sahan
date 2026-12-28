import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

// Regression guards for rules that broke once (docs/ai/BUGS.md) and that no reviewer sees in a
// diff: a new route or component that forgets the rule fails here. They read the source, so they
// say that the check is there and comes first; e2e/security.spec.ts says that it works.

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");
const files = (folder: string, ending: RegExp) =>
  readdirSync(join(root, folder), { recursive: true, encoding: "utf8" })
    .filter((path) => ending.test(path))
    .map((path) => join(folder, path));
/** Where a call first appears in the code, or -1. */
const at = (source: string, call: RegExp) => source.search(call);

test("every scheduled job checks the secret before it does anything", () => {
  const routes = files("app/api/cron", /route\.ts$/);
  assert.ok(routes.length >= 13);
  // cronRoute checks the secret itself (lib/cron/route.ts); the other routes call the check.
  assert.match(read("lib/cron/route.ts"), /isValidCronSecret\(request\.headers\.get\("authorization"\), process\.env\.CRON_SECRET\)/);
  const open = routes.filter((path) => {
    const source = read(path);
    if (/export const (GET|POST) = cronRoute\(/.test(source)) return false;
    const handler = source.slice(source.indexOf("export async function"));
    const [check, body] = [at(handler, /isValidCronSecret\(/), at(handler, /request\.(json|text|formData|arrayBuffer)\(/)];
    return check < 0 || (body >= 0 && body < check);
  });
  assert.deepEqual(open, []);
});

test("every webhook verifies its sender", () => {
  const routes = files("app/api/webhooks", /route\.ts$/);
  assert.ok(routes.length >= 2);
  assert.deepEqual(routes.filter((path) => !/verify\w+Webhook\(/.test(read(path))), []);
});

// The proxy refuses a cross-site write to every /api path but these two; AGENTS.md says why.
test("only cron and webhook paths skip the cross-site check", () => {
  const proxy = read("proxy.ts");
  assert.match(proxy, /isApi\(pathname\) && !machinePath/);
  assert.match(proxy, /const machinePath = isCron\(pathname\) \|\| isSignedWebhook\(pathname\);/);
  assert.match(proxy, /const isCron = \(pathname: string\) => pathname === "\/api\/cron" \|\| pathname\.startsWith\("\/api\/cron\/"\);/);
  assert.match(proxy, /const isSignedWebhook = \(pathname: string\) => pathname\.startsWith\("\/api\/webhooks\/"\);/);
});

// A public write that reads the whole body lets one request hold megabytes in memory.
test("no public API route reads a body without a size limit", () => {
  const machine = /^app\/api\/(cron|webhooks|admin|auth)\//;
  const unlimited = files("app/api", /route\.ts$/).filter((path) => !machine.test(path) && /request\.(json|text|formData|arrayBuffer)\(/.test(read(path)));
  assert.deepEqual(unlimited, []);
});

// Counted first, 100 junk posts closed a form for every visitor for an hour.
test("the limit shared by every visitor is counted after Turnstile", () => {
  for (const path of ["lib/inquiries/submit.ts", "app/api/feedback/route.ts", "app/api/privacy-request/route.ts"]) {
    const source = read(path);
    const [turnstile, shared] = [at(source, /checkTurnstile\(/), at(source, /limit\("\w+:global"/)];
    assert.ok(turnstile > 0 && shared > turnstile, path);
  }
});

test("no screen uses the browser's own confirm, alert or prompt", () => {
  const found = [...files("app", /\.tsx?$/), ...files("components", /\.tsx?$/)].filter((path) => /\bwindow\.(confirm|alert|prompt)\(|(^|[\s;(=!&|])(confirm|alert|prompt)\(["'`]/m.test(read(path)));
  assert.deepEqual(found, []);
});

// A secret on either side of === or !==. "Is it set?" (undefined, null, "") is not a comparison of secrets; the
// lookarounds take the spaces with them, so no spacing gets around them.
const SECRET = String.raw`(?:process\.)?env\.\w*(?:SECRET|TOKEN|KEY)\b`;
// Whole operands only: `nullableToken` and `possiblynull` are names, not null.
const UNSET_BEFORE = String.raw`(?:(?<![\w$.])(?:undefined|null)|"")`;
const UNSET_AFTER = String.raw`(?:(?:undefined|null)(?![\w$])|"")`;
const SECRET_COMPARED = new RegExp(`(?<!${UNSET_BEFORE}\\s*)[!=]==\\s*${SECRET}|${SECRET}\\s*[!=]==(?!\\s*${UNSET_AFTER})`);

test("secrets are compared in constant time, never with ===", () => {
  for (const line of ["token === env.CRON_SECRET", "process.env.CRON_SECRET!==header", "env.API_KEY  ===  given", 'if ("x" === env.UNLOCK_TOKEN)', "env.CRON_SECRET === nullableToken", "possiblynull === env.CRON_SECRET"]) {
    assert.match(line, SECRET_COMPARED);
  }
  for (const line of ["env.CRON_SECRET === undefined", 'env.API_KEY  !==  ""', "process.env.UNLOCK_TOKEN===null", "undefined === env.CRON_SECRET", 'if ("" !== env.API_KEY)']) {
    assert.doesNotMatch(line, SECRET_COMPARED);
  }
  const compared = [...files("lib", /\.ts$/), ...files("app/api", /\.ts$/), "proxy.ts"].filter((path) => !/\.test\.ts$/.test(path)).filter((path) => SECRET_COMPARED.test(read(path)));
  assert.deepEqual(compared, []);
});
