import type { Rendered } from "@sahan-sac/email-kit/layout";

import { providerAlert, integrationAlert, limitAlert } from "@/lib/email/templates";
import { log } from "@/lib/log";

import { runScheduledChecks, type ScheduleDeps, type ScheduleResult } from "./checks";
import { limitAlertsFrom, purposeAlerts, type LimitMeterInput, type PurposeProviders } from "./alerts";
import type { OpenIncident } from "@/lib/data/ai-incidents";
import type { Transact } from "./record";
import type { HealthStateRepo } from "@/lib/data/health-state";

// One health pass (#144), run beside the monitors job: the scheduled free checks
// under one 10 s cap, then the purpose and limit alerts. Every failure is logged and
// contained. The alerts are sent after their state is committed.

/** The scheduled checks' whole time: providers and integration pings, in parallel. */
export const CHECK_CAP_MS = 10_000;

export const PURPOSE_LABEL: Record<string, string> = { blog: "Blog", chat: "Chat" };

export interface HealthDeps {
  now: () => Date;
  /** The cap on the scheduled checks. Tests pass a short one. */
  checkCapMs?: number;
  schedule: ScheduleDeps;
  purposes: () => Promise<PurposeProviders[]>;
  open: () => Promise<OpenIncident[]>;
  meters: () => Promise<LimitMeterInput[]>;
  transact: Transact;
  healthState: Pick<HealthStateRepo, "claim" | "release">;
  /** Names a Provider for the email, from its id. */
  providerName: (id: string) => string;
  /** Sends one email to the developers. Resolves to false when it was not sent. */
  mail: (message: Rendered) => Promise<boolean>;
}

export interface HealthSummary {
  checks: ScheduleResult | null;
  purposeAlerts: number;
  limitAlerts: number;
}

/** `value`, or null when `ms` passes first. The timer is cleared either way. */
export async function withinCap<T>(work: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/**
 * The monitors job and the health pass, side by side. The monitors start at once and
 * their result never waits on a check: a failed or slow health pass is logged and ignored.
 */
export async function runMonitorsAndHealth<T>(monitors: () => Promise<T>, health: () => Promise<unknown>): Promise<T> {
  const [result] = await Promise.all([monitors(), health().catch((error: unknown) => log.warn("health pass failed", { error: error instanceof Error ? error.name : "unknown" }))]);
  return result;
}

export async function runHealthPass(deps: HealthDeps): Promise<HealthSummary> {
  const checks = await withinCap(runScheduledChecks(deps.schedule), deps.checkCapMs ?? CHECK_CAP_MS).catch((error: unknown) => {
    log.warn("scheduled checks failed", { error: error instanceof Error ? error.name : "unknown" });
    return null;
  });
  const send = async (message: Rendered): Promise<boolean> => {
    try {
      return await deps.mail(message);
    } catch (error) {
      log.warn("health alert email failed", { error: error instanceof Error ? error.name : "unknown" });
      return false;
    }
  };

  const at = deps.now();
  const [open, purposes, meters] = await Promise.all([deps.open(), deps.purposes(), deps.meters()]);
  const transitions = await purposeAlerts({ purposes, open, at, transact: deps.transact }).catch((error: unknown) => {
    log.warn("purpose alerts failed", { error: error instanceof Error ? error.name : "unknown" });
    return [];
  });
  for (const transition of transitions) {
    const providers = transition.providerIds.map((id) => ({ name: deps.providerName(id), errorClass: open.find((i) => i.providerId === id)?.lastError ?? null }));
    await send(providerAlert({ state: transition.state, purpose: PURPOSE_LABEL[transition.purpose] ?? transition.purpose, providers }));
  }

  for (const integration of checks?.integrations ?? []) {
    const state = integration.transition === "opened" ? "down" : "recovered";
    // A media account's row names its bucket or cloud: the email says only that it is a media account.
    const name = integration.name.startsWith("Media: ") ? "Media storage account" : integration.name;
    await send(integrationAlert({ state, name, failures: integration.failures }));
  }

  // One email per limit and period: claimed first, given back if the send fails, so the next pass tries again.
  const limits = limitAlertsFrom(meters, at);
  for (const alert of limits) {
    if (!(await deps.healthState.claim(alert.key, at))) continue;
    const ok = await send(limitAlert({ provider: deps.providerName(alert.provider), model: alert.model, period: alert.period, metric: alert.metric, percent: alert.percent }));
    if (!ok) await deps.healthState.release(alert.key).catch(() => {});
  }
  return { checks, purposeAlerts: transitions.length, limitAlerts: limits.length };
}
