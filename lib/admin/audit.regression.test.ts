import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

// Regression e67d515: actions wrote their audit row outside the mutation's
// transaction, so a rolled-back change still left an audit row (and a failed
// audit write did not roll the change back). Every `await audit(...)` in a
// server action must pass the transaction client as its second argument.
// Sign-in/out use auditSafe after side effects; that is checked elsewhere.

const ACTIONS = join(process.cwd(), "lib/actions");
// share.ts stores nothing: the audit row is the only write, so there is no mutation to join.
const NO_MUTATION = new Set(["share.ts"]);

/** Every `await audit(...)` call in the source, with its 1-based line. */
function auditCalls(source: string): { line: number; call: string }[] {
  const calls: { line: number; call: string }[] = [];
  for (let start = source.indexOf("await audit("); start >= 0; start = source.indexOf("await audit(", start + 1)) {
    let depth = 0;
    let end = start + "await audit".length;
    for (; end < source.length; end++) {
      if (source[end] === "(") depth++;
      else if (source[end] === ")" && --depth === 0) break;
    }
    calls.push({ line: source.slice(0, start).split("\n").length, call: source.slice(start, end + 1) });
  }
  return calls;
}

test("every server-action audit() call joins the mutation's transaction", () => {
  const offenders: string[] = [];
  let seen = 0;
  for (const file of readdirSync(ACTIONS).filter((name) => name.endsWith(".ts") && !name.includes(".test."))) {
    if (NO_MUTATION.has(file)) continue;
    for (const { line, call } of auditCalls(readFileSync(join(ACTIONS, file), "utf8"))) {
      seen++;
      if (!/,\s*tx\s*,?\s*\)$/.test(call)) offenders.push(`lib/actions/${file}:${line}`);
    }
  }
  assert.ok(seen > 20, `expected many audit() calls, found ${seen}: the scan is broken`);
  assert.deepEqual(offenders, [], "audit() outside a transaction; pass the tx client");
});

test("the scanner flags an audit() call without a transaction client", () => {
  const calls = auditCalls(`await audit({ action: "x", meta: { a: f(1) } });\nawait audit({ action: "y" }, tx);`);
  assert.equal(calls.length, 2);
  assert.equal(/,\s*tx\s*,?\s*\)$/.test(calls[0].call), false);
  assert.equal(/,\s*tx\s*,?\s*\)$/.test(calls[1].call), true);
});
