import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

// Its own process: react-dom/server does not load under the react-server condition the tests run with.
test("components/icons/static-icons.ts matches the animated icons", () => {
  const run = spawnSync(process.execPath, ["--import", "tsx", "scripts/static-icons.mts", "--check"], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
});
