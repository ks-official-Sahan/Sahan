import "server-only";

import { randomUUID } from "node:crypto";

import { after } from "next/server";

import type { AiRunReport } from "@sahan-sac/ai-core/providers";

import { withTx } from "@/lib/data";
import type { AiRequestRowInput, AiUsageTotalInput } from "@/lib/data/ai-activity";
import { log } from "@/lib/log";

import { planRun } from "./model";

// Writes an AI run to the request log after its response. The write is best
// effort: a failure is logged by error name only and never reaches the caller.

export interface RecordDeps {
  write: (requests: AiRequestRowInput[], totals: AiUsageTotalInput[]) => Promise<void>;
  /** Runs a task after the response; outside a request it runs at once. */
  schedule: (task: () => Promise<void>) => void;
  now: () => Date;
  newId: () => string;
}

const production: RecordDeps = {
  // One transaction: a crash never leaves attempt rows without their totals.
  write: (requests, totals) => withTx((tx) => tx.aiActivity.record(requests, totals)),
  schedule: (task) => {
    try {
      after(task);
    } catch {
      void task();
    }
  },
  now: () => new Date(),
  newId: () => randomUUID(),
};

export function recordAiRun(report: AiRunReport, deps: RecordDeps = production): void {
  const plan = planRun(report, deps.newId(), deps.now());
  if (plan.requests.length === 0) return;
  deps.schedule(async () => {
    try {
      await deps.write(plan.requests, plan.totals);
    } catch (error) {
      log.warn("AI request log write failed", { error: error instanceof Error ? error.name : "unknown" });
    }
  });
}
