// Prints .tmp-e2e/lcov.info (npm run test:coverage) as a Markdown table, one row per folder of lib/.
import { existsSync, readFileSync } from "node:fs";

const FILE = ".tmp-e2e/lcov.info";
if (!existsSync(FILE)) {
  console.log("No coverage: the tests did not finish.");
  process.exit(0);
}
const folders = new Map();
let folder = "";
for (const line of readFileSync(FILE, "utf8").split("\n")) {
  if (line.startsWith("SF:")) {
    const [, first, rest] = line.slice(3).replaceAll("\\", "/").split("/");
    folder = rest ? `lib/${first}` : "lib";
  }
  const count = /^(LH|LF|BRH|BRF):(\d+)$/.exec(line);
  if (!count) continue;
  for (const key of [folder, "**All**"]) {
    const row = folders.get(key) ?? { LH: 0, LF: 0, BRH: 0, BRF: 0 };
    row[count[1]] += Number(count[2]);
    folders.set(key, row);
  }
}
const percent = (hit, found) => (found ? `${((100 * hit) / found).toFixed(1)}%` : "n/a");
console.log("| Folder | Lines | Branches | Lines not covered |\n| --- | --- | --- | --- |");
for (const [name, { LH, LF, BRH, BRF }] of [...folders].sort((a, b) => b[1].LF - b[1].LH - (a[1].LF - a[1].LH))) {
  console.log(`| ${name} | ${percent(LH, LF)} | ${percent(BRH, BRF)} | ${LF - LH} |`);
}
