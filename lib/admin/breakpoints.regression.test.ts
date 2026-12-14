import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

// Regression: tailwind.config.ts defines `sm` as max-width 767px, so a
// mobile-first `sm:grid-cols-3` applied on phones only. /admin/emails squeezed
// three columns into 375px and scrolled sideways. Admin layouts step up with
// `s640:`/`s768:`; Mantine's `{ sm: n }` props are mobile-first and fine.

const ROOTS = ["app/admin", "components/admin"].map((dir) => join(process.cwd(), dir));
const MOBILE_FIRST_SM = /(?<![\w-])sm:(grid-cols-|col-span-|flex-row|items-|justify-)/;

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return files(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

test("admin code never uses Tailwind's max-width `sm:` as a mobile-first step", () => {
  const hits = ROOTS.flatMap(files).flatMap((path) =>
    readFileSync(path, "utf8")
      .split("\n")
      .flatMap((line, index) => (MOBILE_FIRST_SM.test(line) ? [`${path.slice(process.cwd().length + 1)}:${index + 1}`] : [])),
  );
  assert.deepEqual(hits, []);
});
