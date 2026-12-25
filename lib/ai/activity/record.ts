import "server-only";

import { randomUUID } from "node:crypto";

import { after } from "next/server";

import type { AiRunReport } from "@sahan-sac/ai-core/providers";

import { getEnv } from "@/lib/env";
import { isDbUnavailable, withTx } from "@/lib/data";
import type { AiRequestRowInput, AiUsageTotalInput } from "@/lib/data/ai-activity";
import { log } from "@/lib/log";
import { readSavedConfig, readVisitorConfig } from "@/lib/ai/runtime";
import type { SavedRead } from "@/lib/ai/runtime-core";
import { attemptOutcomes, recordOutcomes } from "@/lib/health/record";
import { enqueue, type Write } from "@/lib/neon/outbox";
import { databaseResting } from "@/lib/neon/rest";

import { priceOf, type AiConfig } from "@sahan-sac/ai-core/config";
import { paidAllowed } from "@sahan-sac/ai-core/models";

import { planRun, type PriceFor } from "./model";

// Writes an AI run to the request log after its response. The write is best
// effort: a failure is logged by error name only and never reaches the caller.
// Each attempt's cost is fixed here, from the price in force when it ran.
//
// A visitor's question (recordVisitorRun, the public chat route only) must not wake a
// resting database: its rows wait in the encrypted queue (lib/neon/outbox.ts) with the
// time they were made, and its price comes from the saved copy of the configuration.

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
function pricesFrom(config: AiConfig, paid: boolean): PriceFor {
  return (providerId, model) => (model === null ? null : priceOf(config, providerId, paid)(model));
}

export interface HoldDeps {
  resting: () => Promise<boolean>;
  /** False when there is no queue to take the writes. */
  enqueue: (writes: Write[]) => Promise<boolean>;
}

const holdDeps: HoldDeps = { resting: () => databaseResting("chat"), enqueue };
const neverResting: HoldDeps = { resting: async () => false, enqueue };

/**
 * Queues the writes while the database rests, or when it does not answer; `direct` saves them now otherwise,
 * and when there is no queue. Not saver(): that runs a single write outside a transaction, and both writes
 * here need one (two statements for the log, a row lock for an incident).
 */
export async function holdOr(writes: Write[], direct: () => Promise<unknown>, deps: HoldDeps): Promise<void> {
  if ((await deps.resting()) && (await deps.enqueue(writes))) return;
  try {
    await direct();
  } catch (error) {
    if (!isDbUnavailable(error) || !(await deps.enqueue(writes))) throw error;
  }
}

async function pricesOf(read: SavedRead): Promise<PriceFor | null> {
  if (read.kind === "unreadable") return null;
  const config: AiConfig = read.kind === "saved" ? read.saved.config : {};
  return pricesFrom(config, paidAllowed(getEnv()));
}

/** Exported for tests. */
export const recordDeps = (hold: HoldDeps, config: () => Promise<SavedRead>): RecordDeps => ({
  // One transaction: a crash never leaves attempt rows without their totals.
  write: (requests, totals) => holdOr([["aiActivity", "record", requests, totals]], () => withTx((tx) => tx.aiActivity.record(requests, totals)), hold),
  schedule: (task) => {
    try {
      after(task);
    } catch {
      void task();
    }
  },
  prices: async () => pricesOf(await config()),
  now: () => new Date(),
  newId: () => randomUUID(),
  outcomes: async (report) => {
    const outcomes = attemptOutcomes(report.attempts);
    if (outcomes.length === 0) return;
    // Made here, so an outcome applied later from the queue keeps the time it happened.
    const at = new Date();
    // shortcut: queued outcomes are applied in the order they were made, after any the admin's checks recorded
    // meanwhile, so an incident can open late or close early by one outcome. Order by `at` in the repository if that shows.
    const held = (await hold.resting()) && (await hold.enqueue(outcomes.map(({ providerId, outcome }): Write => ["aiIncidents", "recordOutcome", providerId, outcome, at, "request"])));
    if (!held) await recordOutcomes(outcomes, at, "request", (fn) => withTx((tx) => fn(tx)));
  },
});

const production = recordDeps(neverResting, readSavedConfig);
const visitor = recordDeps(holdDeps, readVisitorConfig);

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

/** recordAiRun for the public chat route alone: nothing here wakes a resting database. */
export function recordVisitorRun(report: AiRunReport): void {
  recordAiRun(report, visitor);
}
