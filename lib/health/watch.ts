import { applyOutcome, type Outcome } from "@sahan-sac/ai-core/incidents";
import type { Rendered } from "@sahan-sac/email-kit/layout";

import { integrationAlert, siteAlert } from "@/lib/email/templates";
import { log } from "@/lib/log";

import { CHECK_CAP_MS, CHECK_EVERY_MS, withinCap, type ProbeGroup } from "./checks";

// The checks that must work while the database sleeps or is down: they run on
// every monitors pass, quiet ones too, and keep their state in Redis. The
// database, Redis itself and the media accounts stay with the health pass
// (./run.ts), because checking them needs the database or Redis.

/** One service's last result. */
export interface Watched {
  failures: number;
  /** True once the "down" email went out, until the "recovered" one did. */
  down: boolean;
  checkedAt: number;
}
export type WatchState = Record<string, Watched>;

/** An allowance that is used up bit by bit. `key` names the limit and its period. */
export interface Allowance {
  key: string;
  name: string;
  used: number;
  limit: number;
  /** What happens at the limit, in one sentence. */
  effect: string;
}

export interface WatchDeps {
  now: () => number;
  /** Throws when Redis does not answer: the health pass reports that. */
  read: () => Promise<WatchState | null>;
  write: (state: WatchState) => Promise<unknown>;
  probes: ProbeGroup[];
  allowances: () => Promise<Allowance[]>;
  /** When the newest Neon usage report came in. Undefined when none is expected. */
  usageReportedAt: () => Promise<number | null | undefined>;
  mail: (message: Rendered) => Promise<boolean>;
  once: (key: string, ttlSeconds: number, message: Rendered) => Promise<void>;
  capMs?: number;
}

const DAY_SECONDS = 86_400;
const WARN_AT = 0.8;
/** The watchdog reports every hour; a day without one means it stopped. */
const REPORT_LATE_MS = DAY_SECONDS * 1000;

async function watchServices(deps: WatchDeps): Promise<void> {
  const at = deps.now();
  const before = (await deps.read()) ?? {};
  // A second run at the same time must not count one failure twice.
  if (Object.values(before).some((row) => at - row.checkedAt < CHECK_EVERY_MS)) return;

  const groups = await Promise.all(deps.probes.map((group) => withinCap(group.run().catch(() => null), deps.capMs ?? CHECK_CAP_MS)));
  const after: WatchState = {};
  const mails: Array<{ name: string; message: Rendered; retry: boolean }> = [];
  for (const { name, reachable } of groups.flatMap((rows) => rows ?? [])) {
    if (reachable === null) continue;
    const { failures, down } = before[name] ?? { failures: 0, down: false };
    const outcome: Outcome = reachable ? { ok: true } : { ok: false, errorClass: "unreachable" };
    const step = applyOutcome({ failures, open: down, lastError: null }, outcome, "check");
    after[name] = { failures: step.failures, down: step.open, checkedAt: at };
    if (step.open !== down) mails.push({ name, retry: down, message: integrationAlert({ state: step.open ? "down" : "recovered", name, failures: step.failures }) });
  }
  // Saved first, so a run that dies while mailing does not mail everything again.
  await deps.write({ ...before, ...after });
  const unsent: WatchState = {};
  for (const { name, message, retry } of mails) {
    if (!(await deps.mail(message).catch(() => false))) unsent[name] = { ...after[name], down: retry };
  }
  if (Object.keys(unsent).length > 0) await deps.write({ ...before, ...after, ...unsent });
}

async function watchAllowances(deps: WatchDeps): Promise<void> {
  for (const { key, name, used, limit, effect } of await deps.allowances()) {
    if (limit <= 0 || used / limit < WARN_AT) continue;
    const full = used >= limit;
    await deps.once(
      `allowance:${key}:${full ? "full" : "near"}`,
      2 * DAY_SECONDS,
      siteAlert({
        title: full ? `${name}: the limit is reached` : `${name}: ${Math.floor((used / limit) * 100)}% used`,
        lines: [`${used} of ${limit} used.`, effect],
      }),
    );
  }
}

async function watchUsageReport(deps: WatchDeps): Promise<void> {
  const reportedAt = await deps.usageReportedAt();
  if (reportedAt === undefined || (reportedAt !== null && deps.now() - reportedAt < REPORT_LATE_MS)) return;
  await deps.once(
    "neon-report-late",
    7 * DAY_SECONDS,
    siteAlert({
      title: "The Neon usage report stopped",
      lines: [
        "The site has had no usage report for over a day, so it cannot see the database limits or switch to the standby database in time.",
        "Check the Watchdog workflow in GitHub Actions, and its secrets CRON_SECRET, NEON_API_KEY and NEON_PROJECT_ID.",
      ],
    }),
  );
}

/** Never throws: one part that fails is logged and does not stop the others or the monitors. */
export async function watchIntegrations(deps: WatchDeps): Promise<void> {
  const parts = { services: watchServices, allowances: watchAllowances, report: watchUsageReport };
  await Promise.all(
    Object.entries(parts).map(([part, run]) => run(deps).catch((error: unknown) => log.warn("integration watch failed", { part, error: error instanceof Error ? error.name : "unknown" }))),
  );
}
