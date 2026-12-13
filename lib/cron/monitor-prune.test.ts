import { test, describe } from "node:test";
import { strict as assert } from "node:assert";

import type { MonitorRepo } from "@/lib/data/monitoring";

import { MONITOR_PRUNE_BATCH, monitorPruneJob } from "./jobs";

describe("monitor prune", () => {
  test("deletes Checks older than 30 days and closed Incidents older than 90 days, in batches", async () => {
    const day = 24 * 60 * 60 * 1000;
    const now = Date.UTC(2026, 11, 13);
    const cutoffs: Record<string, Date> = {};
    // Two full batches then a short one, so the loop must keep going until a batch comes back short.
    const batches = [MONITOR_PRUNE_BATCH, MONITOR_PRUNE_BATCH, 5];
    const repo = {
      async pruneChecks(before: Date) {
        cutoffs.checks = before;
        return batches.shift() ?? 0;
      },
      async pruneIncidents(before: Date) {
        cutoffs.incidents = before;
        return 0;
      },
    } as unknown as Pick<MonitorRepo, "pruneChecks" | "pruneIncidents">;

    const result = await monitorPruneJob({ monitors: repo } as never, now);
    assert.equal(result.deleted, MONITOR_PRUNE_BATCH * 2 + 5);
    assert.equal(cutoffs.checks.getTime(), now - 30 * day);
    assert.equal(cutoffs.incidents.getTime(), now - 90 * day);
  });
});
