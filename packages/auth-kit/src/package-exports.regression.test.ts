import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// Regression d16a325: subpath exports had only an `import` condition, so CommonJS
// loaders (drizzle-kit's require(esm)) failed with ERR_PACKAGE_PATH_NOT_EXPORTED.
test("every auth-kit subpath export has a default condition matching import", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
    exports: Record<string, Record<string, string>>;
  };
  for (const [subpath, conditions] of Object.entries(pkg.exports)) {
    if (typeof conditions !== "object" || !("import" in conditions)) continue;
    assert.equal(conditions.default, conditions.import, `${subpath} needs a default condition`);
  }
});
