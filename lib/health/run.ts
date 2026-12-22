import type { Rendered } from "@sahan-sac/email-kit/layout";

import type { OpenIncident } from "@/lib/data/ai-incidents";
import type { HealthStateRepo } from "@/lib/data/health-state";
import { providerAlert, integrationAlert, limitAlert } from "@/lib/email/templates";
import { log } from "@/lib/log";

import { limitAlertsFrom, purposeAlerts, type LimitMeterInput, type PurposeProviders } from "./alerts";
import { runScheduledChecks, type ScheduleDeps, type ScheduleResult } from "./checks";
import type { Transact } from "./record";

// One health pass (#144), run beside the monitors job: the scheduled free checks, then the
// purpose and limit alerts. Every failure is logged and contained. An alert is sent after its
// state is committed; if the send fails, its state goes back so the next pass sends it again.

export const PURPOSE_LABEL: Record<string, string> = { blog: "Blog", chat: "Chat" };
/** Integration rows of a media account name its bucket or cloud: the email says only that it is a media account. */
const mediaMasked = (name: string) => (name.startsWith("Media: ") ? "Media storage account" : name);

export interface HealthDeps {
  now: () => Date;
  schedule: ScheduleDeps;
  purposes: () => Promise<PurposeProviders[]>;
  open: () => Promise<OpenIncident[]>;
  meters: () => Promise<LimitMeterInput[]>;
  transact: Transact;
  healthState: Pick<HealthStateRepo, "claim" | "release" | "restore">;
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

/**
 * The monitors job and the health pass, side by side. The monitors start at once. The monitors' result is
 * returned as before, but the health pass is always awaited first, so a claimed clock and unsent emails are
 * never cut off. A failed health pass is logged and does not change the monitors' result.
 */
export async function runMonitorsAndHealth<T>(monitors: () => Promise<T>, health: () => Promise<unknown>): Promise<T> {
  const [monitorsDone, healthDone] = await Promise.allSettled([monitors(), health()]);
  if (healthDone.status === "rejected") log.warn("health pass failed", { error: healthDone.reason instanceof Error ? healthDone.reason.name : "unknown" });
  if (monitorsDone.status === "rejected") throw monitorsDone.reason;
  return monitorsDone.value;
}

export async function runHealthPass(deps: HealthDeps): Promise<HealthSummary> {
  // Failed checks (for example the clock's write) do not stop the purpose and limit alerts below.
  const checks = await runScheduledChecks(deps.schedule).catch((error: unknown) => {
    log.warn("scheduled checks failed", { error: error instanceof Error ? error.name : "unknown" });
    return null;
  });
  const at = deps.now();

  // A send that does not go out gives its state back (the same write, only if still unchanged), so the next pass decides again.
  const send = async (message: Rendered, restore?: () => Promise<void>): Promise<boolean> => {
    let ok = false;
    try {
      ok = await deps.mail(message);
    } catch (error) {
      log.warn("health alert email failed", { error: error instanceof Error ? error.name : "unknown" });
    }
    if (!ok && restore) await restore().catch((error: unknown) => log.warn("health alert state not restored", { error: error instanceof Error ? error.name : "unknown" }));
    return ok;
  };

  const [open, purposes, meters] = await Promise.all([deps.open(), deps.purposes(), deps.meters()]);
  const transitions = await purposeAlerts({ purposes, open, at, transact: deps.transact }).catch((error: unknown) => {
    log.warn("purpose alerts failed", { error: error instanceof Error ? error.name : "unknown" });
    return [];
  });
  for (const transition of transitions) {
    const providers = transition.providerIds.map((id) => ({ name: deps.providerName(id), errorClass: open.find((i) => i.providerId === id)?.lastError ?? null }));
    await send(
      providerAlert({ state: transition.state, purpose: PURPOSE_LABEL[transition.purpose] ?? transition.purpose, providers }),
      () => deps.healthState.restore(transition.key, transition.written, transition.previous),
    );
  }

  for (const integration of checks?.integrations ?? []) {
    const state = integration.transition === "opened" ? "down" : "recovered";
    await send(
      integrationAlert({ state, name: mediaMasked(integration.name), failures: integration.failures }),
      () => deps.healthState.restore(integration.key, integration.written, integration.previous),
    );
  }

  // One email per limit and period: claimed first, given back if the send fails, so the next pass tries again.
  const limits = limitAlertsFrom(meters, at);
  for (const alert of limits) {
    if (!(await deps.healthState.claim(alert.key, at))) continue;
    await send(
      limitAlert({ provider: deps.providerName(alert.provider), model: alert.model, period: alert.period, metric: alert.metric, percent: alert.percent }),
      () => deps.healthState.release(alert.key),
    );
  }
  return { checks, purposeAlerts: transitions.length, limitAlerts: limits.length };
}

