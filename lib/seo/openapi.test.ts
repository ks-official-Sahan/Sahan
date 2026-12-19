import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

// public/openapi.json is hand-written: fail when it names a route that is gone.
test("every openapi.json path has a route handler", () => {
  const spec = JSON.parse(readFileSync("public/openapi.json", "utf8")) as { paths: Record<string, unknown> };
  for (const path of Object.keys(spec.paths)) {
    const dir = path.replace(/\{(\w+)\}/g, "[$1]");
    assert.ok(existsSync(`app/api/content/v1${dir}/route.ts`), `no route for ${path}`);
  }
});
