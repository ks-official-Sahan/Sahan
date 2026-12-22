import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// Every package.json export subpath must be built (tsup entry) and published (publishConfig.exports),
// so a published package never lacks a subpath it declares.
const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
  exports: Record<string, unknown>;
  publishConfig: { exports: Record<string, unknown> };
};
const tsup = readFileSync(new URL("../tsup.config.ts", import.meta.url), "utf8");

const subpaths = Object.keys(pkg.exports).filter((key) => key !== "./package.json");

test("every export subpath is a tsup entry", () => {
  for (const key of subpaths) {
    const source = key === "." ? "src/index.ts" : `src/${key.slice(2)}.ts`;
    assert.ok(tsup.includes(`"${source}"`), `${key} is missing from tsup.config.ts entry (${source})`);
  }
});

test("every export subpath is published in publishConfig.exports", () => {
  assert.deepEqual(
    subpaths.filter((key) => !(key in pkg.publishConfig.exports)),
    [],
  );
});
