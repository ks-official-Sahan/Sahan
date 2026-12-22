import assert from "node:assert/strict";
import { test } from "node:test";

import { describeAiCheck } from "./ai-check";

test("a live test stopped by a strict limit says so plainly and that nothing was sent", () => {
  const view = describeAiCheck({ id: "nvidia", ok: false, errorClass: "limit_reached", ms: 0 }, "NVIDIA");
  assert.equal(view.reachable, false);
  assert.equal(view.message, "NVIDIA was not tested: a strict limit stopped it, so nothing was sent.");
});
