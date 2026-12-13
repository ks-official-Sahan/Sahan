import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

// Regression: pruneSupersededBlocks wrote `DELETE FROM content_blocks` while
// its neighbours used table(). Raw SQL resolves names through the role's
// search_path, which on the shared Neon database starts with another app's
// schema, so the cron failed with `relation "content_blocks" does not exist`
// (or, where that app has the table, would delete its rows). Every raw
// statement in lib/ must name this app's tables through table().

const ROOT = process.cwd();

/** Table names this app owns (every @@map in the Prisma schema). */
function ownTables(): string[] {
  const schema = readFileSync(join(ROOT, "prisma/schema.prisma"), "utf8");
  return [...schema.matchAll(/@@map\("([a-z_][a-z0-9_]*)"\)/g)].map((match) => match[1]);
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name) && !entry.name.includes(".test."))
    .map((entry) => join(entry.parentPath, entry.name));
}

test("raw SQL in lib/ names this app's tables through table()", () => {
  const tables = ownTables();
  assert.ok(tables.includes("content_blocks"), "schema.prisma @@map names were not found");
  const bare = new RegExp(`\\b(?:FROM|JOIN|INTO|UPDATE|TABLE)\\s+"?(?:${tables.join("|")})"?(?![a-z0-9_])`, "i");
  const offenders: string[] = [];
  for (const file of sourceFiles(join(ROOT, "lib"))) {
    readFileSync(file, "utf8")
      .split("\n")
      .forEach((line, index) => {
        if (bare.test(line) && !line.trimStart().startsWith("//") && !line.trimStart().startsWith("*")) {
          offenders.push(`${file.slice(ROOT.length + 1)}:${index + 1}: ${line.trim()}`);
        }
      });
  }
  assert.deepEqual(offenders, [], `Unqualified table names in raw SQL:\n${offenders.join("\n")}`);
});

test("the guard catches the original bug", () => {
  const bare = /\b(?:FROM|JOIN|INTO|UPDATE|TABLE)\s+"?(?:content_blocks)"?(?![a-z0-9_])/i;
  assert.ok(bare.test("        DELETE FROM content_blocks"));
  assert.ok(!bare.test('        DELETE FROM ${table("content_blocks")}'));
});
