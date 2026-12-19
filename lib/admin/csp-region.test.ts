import assert from "node:assert/strict";
import { test } from "node:test";

import { cspRegion } from "./csp-region";

test("only /admin/monitoring and its subpaths are the monitoring region", () => {
  assert.equal(cspRegion("/admin/monitoring"), "monitoring");
  assert.equal(cspRegion("/admin/monitoring/abc"), "monitoring");
  assert.equal(cspRegion("/admin/monitoringx"), "default");
  assert.equal(cspRegion("/admin/users"), "default");
  assert.equal(cspRegion("/admin"), "default");
});
