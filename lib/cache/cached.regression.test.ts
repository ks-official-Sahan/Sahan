import assert from "node:assert/strict";
import { test } from "node:test";

import { cached, retryUnavailable } from "./cached";

const dropped = () => Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" });

function withEnv(key: string, value: string | undefined, run: () => Promise<void>): Promise<void> {
  const saved = process.env[key];
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
  return run().finally(() => {
    if (saved === undefined) delete process.env[key];
    else process.env[key] = saved;
  });
}

// Regression 6b07b85: retry hard only while building. Runtime makes 2 attempts, the build 4.
test("retryUnavailable makes 2 attempts at runtime and 4 during the build", async () => {
  const attemptsIn = async (phase: string | undefined) => {
    let calls = 0;
    await withEnv("NEXT_PHASE", phase, async () => {
      await assert.rejects(
        retryUnavailable(async () => {
          calls += 1;
          throw dropped();
        }, undefined, 0),
        /ECONNRESET/
      );
    });
    return calls;
  };
  assert.equal(await attemptsIn(undefined), 2);
  assert.equal(await attemptsIn("phase-production-build"), 4);
});

// Regression 0390031: without a database, cached() runs the loader directly, so a dropped
// connection is not retried inside a "use cache" scope (a prerender failure).
test("cached() without DATABASE_URL runs the loader once, outside any cache scope", async () => {
  await withEnv("DATABASE_URL", undefined, async () => {
    let calls = 0;
    const load = cached(
      async (_id: string) => {
        calls += 1;
        throw dropped();
      },
      ["regression", "no-database"],
      { tags: ["regression"] }
    );
    await assert.rejects(load("a"), /ECONNRESET/);
    assert.equal(calls, 1, "no retry loop without a database");
  });
});

// Regression: a stalled database connection held the fill until Next's own limit failed the render.
test("retryUnavailable gives up on a load that never answers, and retries it", async () => {
  let calls = 0;
  const load = () => {
    calls += 1;
    return calls === 1 ? new Promise<string>(() => {}) : Promise.resolve("ok");
  };
  assert.equal(await retryUnavailable(load, 2, 0, 20), "ok");
  await assert.rejects(retryUnavailable(() => new Promise(() => {}), 2, 0, 20), /cache fill timed out/);
});
