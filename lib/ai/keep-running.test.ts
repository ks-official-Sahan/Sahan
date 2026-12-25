import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const { functions } = JSON.parse(readFileSync("vercel.json", "utf8")) as { functions: Record<string, { supportsCancellation?: boolean }> };

test("every AI route Vercel may cancel keeps its run until it is recorded", () => {
  const routes = Object.keys(functions).filter((path) => functions[path].supportsCancellation && path.startsWith("app/api/admin/"));
  assert.ok(routes.length > 0);
  for (const path of routes) {
    assert.ok(existsSync(path), `${path} exists`);
    const source = readFileSync(path, "utf8");
    assert.match(source, /keepRunning\(/, `${path} calls keepRunning`);
    assert.match(source, /request\.signal/, `${path} stops on request.signal`);
  }
});
