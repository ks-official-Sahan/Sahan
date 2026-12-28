#!/usr/bin/env node
/**
 * Mutation check: do the tests notice when security code is broken?
 *
 * For each file below it makes one small change at a time (=== to !==, < to <=, && to ||,
 * true to false, a `!` removed), runs that file's tests,
 * and puts the file back. A change the tests do not notice is a "survivor": a line no test
 * really checks. Coverage says a line ran; this says a test would fail without it.
 *
 *   node scripts/mutation-check.mjs            every target
 *   node scripts/mutation-check.mjs ssrf       targets whose path has "ssrf"
 *   MUTATION_MIN=80                            fail under this score (default 80)
 *
 * It edits the file in place and restores it, also on Ctrl-C. Run it on a clean tree.
 * Weekly in CI (.github/workflows/deep.yml). No dependency: the changes are text rules.
 * shortcut: text rules, not a parser, so a change inside a string or comment can count as
 * a survivor. Move to Stryker if the target list grows past what one person can read.
 */
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const FUZZ = "lib/security/fuzz.test.ts";
const TARGETS = [
  ["lib/monitoring/ssrf.ts", ["lib/monitoring/runners.test.ts", FUZZ]],
  ["lib/inquiries/token.ts", ["lib/inquiries/token.test.ts", FUZZ]],
  ["lib/admin/csv.ts", ["lib/admin/csv.test.ts", FUZZ]],
  ["lib/security/read-body.ts", ["lib/security/read-body.test.ts", FUZZ]],
  ["lib/security/public-csp.ts", ["lib/security/public-csp.test.ts"]],
  ["lib/email/attempt-hint.ts", ["lib/email/attempt-hint.test.ts"]],
];

const RULES = [
  [/===/g, "!=="],
  [/!==/g, "==="],
  [/&&/g, "||"],
  [/\|\|/g, "&&"],
  [/(?<![<=!>])<=(?!=)/g, "<"],
  [/(?<![<=!>-])>=(?!=)/g, ">"],
  [/ < /g, " <= "],
  [/ > /g, " >= "],
  [/\btrue\b/g, "false"],
  [/\bfalse\b/g, "true"],
  [/if \(!/g, "if ("],
];

const code = (line) => !/^\s*(\/\/|\*|\/\*|import |export type |type |interface )/.test(line);
// Awaited, not spawnSync: a signal handler only runs when the event loop is free, so a blocking
// run would ignore Ctrl-C until every change was tried.
let child;
const runTests = (tests) =>
  new Promise((resolve) => {
    child = spawn("node", ["--conditions=react-server", "--import", "tsx", "--test", ...tests], { stdio: "ignore", timeout: 120_000 });
    child.on("close", (status) => resolve(status === 0)).on("error", () => resolve(false));
  });

const only = process.argv[2];
const min = Number(process.env.MUTATION_MIN ?? 80);
let restore = () => {};
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => (child?.kill("SIGKILL"), restore(), process.exit(130)));

let killed = 0;
let total = 0;
const survivors = [];
for (const [file, tests] of TARGETS.filter(([file]) => !only || file.includes(only))) {
  const original = readFileSync(file, "utf8");
  restore = () => writeFileSync(file, original);
  if (!(await runTests(tests))) throw new Error(`${file}: its tests fail before any change`);
  const lines = original.split("\n");
  let fileKilled = 0;
  let fileTotal = 0;
  try {
    for (const [index, line] of lines.entries()) {
      if (!code(line)) continue;
      for (const [pattern, replacement] of RULES) {
        for (const match of line.matchAll(pattern)) {
          const changed = line.slice(0, match.index) + replacement + line.slice(match.index + match[0].length);
          writeFileSync(file, lines.with(index, changed).join("\n"));
          fileTotal++;
          if (await runTests(tests)) survivors.push(`${file}:${index + 1}  ${match[0]} -> ${replacement}   ${line.trim().slice(0, 90)}`);
          else fileKilled++;
        }
      }
    }
  } finally {
    restore();
  }
  console.log(`${file}: ${fileKilled} of ${fileTotal} changes caught`);
  killed += fileKilled;
  total += fileTotal;
}

const score = total ? Math.round((killed / total) * 100) : 100;
console.log(`\nMutation score: ${score}% (${killed} of ${total}). Floor: ${min}%.`);
if (survivors.length) console.log(`\nNot caught by any test:\n${survivors.join("\n")}`);
process.exit(score >= min ? 0 : 1);
