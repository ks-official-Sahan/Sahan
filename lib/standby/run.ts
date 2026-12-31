import "server-only";

import { randomUUID } from "node:crypto";

import { withHooks } from "@/lib/backup/prisma-db";
import { backupLock } from "@/lib/backup/run";
import { readStandbyState, saveStandbyState, standbyConfigured, type StandbyState } from "@/lib/db/active";
import { openDatabase } from "@/lib/db/prisma";
import { runtimeSchema } from "@/lib/db/url";
import { siteAlert } from "@/lib/email/templates";
import { alertDevelopersOnce } from "@/lib/health/alert-once";
import { log } from "@/lib/log";
import { forgetNeonState, readUsage } from "@/lib/neon/rest";

import { nextStep, type Step } from "./decide";
import { copyToStandby, recoverSwitch, type SwitchDeps, switchDatabase } from "./switch";

// One run of the standby database: decides, takes the lock it shares with
// backups and restores, and does the one step that is due. Called by
// /api/cron/standby and scripts/standby.ts.

/** For the read and for the write of a copy; both together fit one 60 s request. */
const COPY_TIMEOUT_MS = 22_000;
const DAY_SECONDS = 86_400;
const LABEL = { primary: "primary database", backup: "standby database" } as const;

export interface StandbyRun {
  step: Step | "off" | "busy" | "failed";
  state: StandbyState | null;
  tables?: number;
  rows?: number;
  error?: string;
}

/** What is due now, without touching a database. */
export async function dueStep(now = Date.now()): Promise<{ step: Step; state: StandbyState }> {
  const [state, primary, backup] = await Promise.all([readStandbyState(), readUsage("primary", now), readUsage("backup", now)]);
  return { step: nextStep(state, { primary, backup }, now), state };
}

/** `forced` replaces the decision, for the command line. */
export async function runStandby(options: { forced?: "copy" | "switch"; timeoutMs?: number } = {}): Promise<StandbyRun> {
  if (!standbyConfigured()) return { step: "off", state: null };
  const before = await dueStep();
  if (before.step === "none" && !options.forced) return before;

  const token = randomUUID();
  if (!(await backupLock.acquire(token))) return { step: "busy", state: before.state };
  const clients = { primary: openDatabase("primary"), backup: openDatabase("backup") };
  const deps: SwitchDeps = {
    databases: { primary: withHooks({}, clients.primary), backup: withHooks({}, clients.backup) },
    schema: runtimeSchema(process.env),
    save: saveStandbyState,
    now: Date.now,
    timeoutMs: options.timeoutMs ?? COPY_TIMEOUT_MS,
  };
  let step: Step = before.step;
  try {
    // Asked again under the lock: the run that held it may have done the work.
    const due = await dueStep();
    let { state } = due;
    step = due.step === "recover" ? "recover" : (options.forced ?? due.step);
    if (step === "none") return { step, state };
    if (step === "recover") {
      state = await recoverSwitch(state, deps);
      return { step, state };
    }
    const done = step === "copy" ? await copyToStandby(state, deps) : await switchDatabase(state, deps);
    if (step === "switch") {
      forgetNeonState();
      await alertDevelopersOnce(
        `standby:${done.state.since}`,
        DAY_SECONDS,
        siteAlert({
          title: `The site now uses the ${LABEL[done.state.active]}`,
          lines: [
            `${done.copied.rows} rows in ${done.copied.tables} tables were copied and checked first.`,
            done.state.active === "backup" ? "It goes back by itself when the primary database has compute hours again." : "The standby database gets its regular copies again.",
          ],
        })
      );
    }
    log.info("standby database", { step, active: done.state.active, ...done.copied });
    return { step, state: done.state, ...done.copied };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log.error("standby database: step failed", { step, error: message });
    await alertDevelopersOnce(
      `standby-failed:${step}`,
      DAY_SECONDS,
      siteAlert({
        title: step === "copy" ? "The copy to the standby database failed" : "The switch between the databases failed",
        lines: [message.slice(0, 300), "The site stays on the database it used before, and tries again within hours.", "The state is in the admin under Backups."],
      })
    );
    return { step: "failed", state: before.state, error: message };
  } finally {
    await Promise.allSettled([clients.primary.$disconnect(), clients.backup.$disconnect(), backupLock.release(token)]);
  }
}
