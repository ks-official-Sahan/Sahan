import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

/**
 * Rules every migration must keep. Applying them all to an empty database and checking the
 * result against prisma/schema.prisma is done by `pnpm e2e:local` and the e2e workflow; this
 * file guards what that run cannot see: order, and data loss on a database that has rows.
 */

const ROOT = join(process.cwd(), "prisma", "migrations");
const NAMES = readdirSync(ROOT).filter((name) => statSync(join(ROOT, name)).isDirectory());
const sql = (name: string) => readFileSync(join(ROOT, name, "migration.sql"), "utf8");

test("each migration has its SQL file and a name that sorts by date", () => {
  assert.ok(NAMES.includes("0_init"));
  const dated = NAMES.filter((name) => name !== "0_init");
  for (const name of dated) {
    assert.match(name, /^\d{14}_[a-z0-9_]+$/, `${name}: use <yyyymmddhhmmss>_<snake_case>`);
    assert.ok(sql(name).trim().length > 0, `${name}: empty migration.sql`);
  }
  assert.equal(new Set(dated.map((name) => name.slice(0, 14))).size, dated.length, "two migrations share a timestamp");
});

test("no migration after the first one destroys data without saying so", () => {
  // Production has rows. A migration that drops or empties something must carry the line
  // `-- data-loss: <why it is safe>` so the loss is a decision, not an accident.
  const DESTRUCTIVE = /\b(DROP\s+TABLE|DROP\s+COLUMN|TRUNCATE|DELETE\s+FROM)\b/i;
  for (const name of NAMES.filter((name) => name !== "0_init")) {
    const text = sql(name);
    const code = text.replace(/--.*$/gm, "");
    if (DESTRUCTIVE.test(code)) assert.match(text, /^-- data-loss: \S/m, `${name}: destructive statement without a "-- data-loss:" note`);
  }
});

test("a new required column has a default, so it can be added to a table with rows", () => {
  for (const name of NAMES.filter((name) => name !== "0_init")) {
    const code = sql(name).replace(/--.*$/gm, "");
    for (const [statement] of code.matchAll(/ADD\s+COLUMN[^,;]*NOT\s+NULL[^,;]*/gi)) {
      assert.match(statement, /\bDEFAULT\b/i, `${name}: ${statement.trim().slice(0, 80)}`);
    }
  }
});
