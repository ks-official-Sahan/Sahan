import "server-only";

import { randomUUID } from "node:crypto";

import { after } from "next/server";

import type { AiRunReport } from "@sahan-sac/ai-core/providers";

import { getEnv } from "@/lib/env";
import { withTx } from "@/lib/data";
import type { AiRequestRowInput, AiUsageTotalInput } from "@/lib/data/ai-activity";
import { log } from "@/lib/log";
import { readSavedConfig } from "@/lib/ai/runtime";
import { attemptOutcomes, recordOutcomes } from "@/lib/health/record";

import { priceOf, type AiConfig } from "@sahan-sac/ai-core/config";
import { paidAllowed } from "@sahan-sac/ai-core/models";

import { planRun, type PriceFor } from "./model";

// Writes an AI run to the request log after its response. The write is best
// effort: a failure is logged by error name only and never reaches the caller.
// Each attempt's cost is fixed here, from the price in force when it ran.

export interface RecordDeps {
  write: (requests: AiRequestRowInput[], totals: AiUsageTotalInput[]) => Promise<void>;
  /** Runs a task after the response; outside a request it runs at once. */
  schedule: (task: () => Promise<void>) => void;
  /** The price source for this run: one saved-configuration read, null when it cannot be read. Called once, after the response. */
  prices: () => Promise<PriceFor | null>;
  now: () => Date;
  newId: () => string;
  /** Provider incidents from this run's attempts (#144). Its own step, so a failed log write never skips it. */
  outcomes?: (report: AiRunReport) => Promise<void>;
}

/** The price in force now: the saved configuration with the environment's paid setting (ai-core priceOf). */
export function pricesFrom(config: AiConfig, paid: boolean): PriceFor {
  return (providerId, model) => (model === null ? null : priceOf(config, providerId, paid)(model));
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
  prices: async () => {
    const read = await readSavedConfig();
    if (read.kind === "unreadable") return null;
    const config: AiConfig = read.kind === "saved" ? read.saved.config : {};
    return pricesFrom(config, paidAllowed(getEnv()));
  },
  now: () => new Date(),
  newId: () => randomUUID(),
  outcomes: async (report) => {
    await recordOutcomes(attemptOutcomes(report.attempts), new Date(), "request", (fn) => withTx((tx) => fn(tx)));
  },
};

export function recordAiRun(report: AiRunReport, deps: RecordDeps = production): void {
  if (report.attempts.length + (report.cancelled?.length ?? 0) === 0) return;
  deps.schedule(async () => {
    try {
      const plan = planRun(report, deps.newId(), deps.now(), await deps.prices());
      if (plan.requests.length === 0) return;
      await deps.write(plan.requests, plan.totals);
    } catch (error) {
      log.warn("AI request log write failed", { error: error instanceof Error ? error.name : "unknown" });
    }
    try {
      await deps.outcomes?.(report);
    } catch (error) {
      log.warn("AI provider incident write failed", { error: error instanceof Error ? error.name : "unknown" });
    }
  });
}
