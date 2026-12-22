import { nextHealth, type Outcome } from "@sahan-sac/ai-core/incidents";

import { recordOutcomes, type HealthTx, type Transact } from "./record";

// The scheduled free checks (#144): each configured Provider's key endpoint and the
// integration pings, at most once per CHECK_EVERY_MS. The clock is one conditional
// write, so overlapping runs cannot both pass it. The caller applies the 10 s cap.

export const CHECK_EVERY_MS = 30 * 60_000;
export const CLOCK_KEY = "scheduled-checks";

/** An integration's reachability from getIntegrationHealth; null means not pinged. */
export interface Probe {
  name: string;
  reachable: boolean | null;
}

export interface IntegrationTransition {
  name: string;
  transition: "opened" | "closed";
  failures: number;
}

export interface ScheduleDeps {
  now: () => Date;
  transact: Transact;
  claimClock: (key: string, at: Date, everyMs: number) => Promise<boolean>;
  /** Configured and switched-on Providers, by id. */
  providerIds: () => Promise<string[]>;
  /** One free check for a Provider: its outcome, or null when it has no free endpoint. Refreshes the model list too. */
  checkProvider: (providerId: string) => Promise<Outcome | null>;
  integrations: () => Promise<Probe[]>;
}

export interface ScheduleResult {
  ran: boolean;
  providersChecked: number;
  integrations: IntegrationTransition[];
}

/** Applies one integration probe in its transaction. Three failures in a row open it ("down"); the next success closes it. */
export function integrationStep(tx: HealthTx, name: string, reachable: boolean, at: Date): Promise<IntegrationTransition | null> {
  const outcome: Outcome = reachable ? { ok: true } : { ok: false, errorClass: "unreachable" };
  return tx.healthState.step(`integration:${name}`, at, (prev) => {
    const step = nextHealth({ failures: prev.consecutiveFailures, open: prev.alertState === "down" }, outcome);
    const transition = step.transition === "opened" || step.transition === "closed" ? { name, transition: step.transition, failures: step.failures } : null;
    return {
      next: { consecutiveFailures: step.failures, alertState: step.open ? "down" : "up", lastError: reachable ? null : "unreachable" },
      result: transition,
    };
  });
}

export async function runScheduledChecks(deps: ScheduleDeps): Promise<ScheduleResult> {
  const at = deps.now();
  if (!(await deps.claimClock(CLOCK_KEY, at, CHECK_EVERY_MS))) return { ran: false, providersChecked: 0, integrations: [] };

  const [providerIds, probes] = await Promise.all([deps.providerIds(), deps.integrations()]);
  // A check that throws says nothing about the Provider: it is no outcome.
  const checked = await Promise.all(providerIds.map(async (providerId) => ({ providerId, outcome: await deps.checkProvider(providerId).catch(() => null) })));
  await recordOutcomes(
    checked.flatMap(({ providerId, outcome }) => (outcome ? [{ providerId, outcome }] : [])),
    at,
    "check",
    deps.transact,
  );

  const integrations: IntegrationTransition[] = [];
  for (const probe of probes) {
    if (probe.reachable === null) continue;
    const transition = await deps.transact((tx) => integrationStep(tx, probe.name, probe.reachable as boolean, at));
    if (transition) integrations.push(transition);
  }
  return { ran: true, providersChecked: providerIds.length, integrations };
}
