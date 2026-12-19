import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
  engines: { node: string };
  publishConfig: { exports: Record<string, { import: string; default?: string }> };
};

// Regression 770320a: engines name the require(esm) floor, not plain ">=20".
test("engines declare the require(esm) Node floor", () => {
  assert.equal(pkg.engines.node, "^20.19.0 || >=22.12.0");
});

// Regression ae3350b: every published export has a default condition, so the CommonJS loader resolves it.
test("every published export carries a default condition matching its import", () => {
  const entries = Object.entries(pkg.publishConfig.exports);
  assert.ok(entries.length > 0);
  for (const [subpath, target] of entries) {
    assert.equal(target.default, target.import, `${subpath} is missing its default condition`);
  }
});
