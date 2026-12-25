import assert from "node:assert/strict";
import { test } from "node:test";

import { isBuildWithoutDb } from "./state";

test("only a build with no database answers from defaults without a read", () => {
  const build = { NEXT_PHASE: "phase-production-build" } as unknown as NodeJS.ProcessEnv;
  assert.equal(isBuildWithoutDb(build), true);
  assert.equal(isBuildWithoutDb({ ...build, DATABASE_URL: "postgresql://u:p@h/db" }), false);
  assert.equal(isBuildWithoutDb({} as NodeJS.ProcessEnv), false);
});
