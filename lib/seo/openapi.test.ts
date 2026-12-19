import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

// public/openapi.json is hand-written: fail when it names a route that is gone.
test("every openapi.json path has a route handler", () => {
  type Servers = Array<{ url: string }>;
  const spec = JSON.parse(readFileSync("public/openapi.json", "utf8")) as { servers: Servers; paths: Record<string, { servers?: Servers }> };
  for (const [path, item] of Object.entries(spec.paths)) {
    // A path-level server (the signed GitHub feed) overrides the content API base.
    const base = (item.servers ?? spec.servers)[0].url;
    const dir = path.replace(/\{(\w+)\}/g, "[$1]");
    assert.ok(existsSync(`app${base}${dir}/route.ts`), `no route for ${base}${path}`);
  }
});
