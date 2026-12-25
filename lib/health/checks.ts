import { applyOutcome, type Outcome } from "@sahan-sac/ai-core/incidents";

import { log } from "@/lib/log";

import { recordOutcomes, type HealthTx, type Transact } from "./record";

// The scheduled free checks (#144): each configured Provider's key endpoint and the
// integration pings, at most once per CHECK_EVERY_MS. The clock is one conditional
// write, so overlapping runs cannot both pass it. Only the network part is capped: a
// check or probe that is late gives no outcome and is logged by name. The state writes
// that follow always run.

// Under two runs of the 15-minute job, so a run that starts a moment early still counts: every 30 minutes in effect.
export const CHECK_EVERY_MS = 25 * 60_000;
export const CLOCK_KEY = "scheduled-checks";
/** The whole network part: every check and probe runs in parallel, each with this cap. */
export const CHECK_CAP_MS = 10_000;

/** An integration's reachability from getIntegrationHealth; null means not pinged. */
export interface Probe {
  name: string;
  reachable: boolean | null;
}

/** One probe group (for example Redis, or all media accounts), named for the log: it never carries a secret or an account name. */
export interface ProbeGroup {
  name: string;
  run: () => Promise<Probe[]>;
}

/** Resolves to `work`'s value, or to null when `ms` passes first. The timer is cleared either way. */
export async function withinCap<T>(work: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

export interface IntegrationTransition {
  /** The health_state key, and the name the email shows. */
  name: string;
  key: string;
  transition: "opened" | "closed";
  failures: number;
  /** alertState before and after this pass wrote it: a failed send puts `previous` back. */
  previous: string | null;
  written: string;
}

export interface ScheduleDeps {
  now: () => Date;
  transact: Transact;
  claimClock: (key: string, at: Date, everyMs: number) => Promise<boolean>;
  /** Configured and switched-on Providers, by id. */
  providerIds: () => Promise<string[]>;
  /** One free check for a Provider: its outcome, or null when it has no free endpoint. Refreshes the model list too. */
  checkProvider: (providerId: string) => Promise<Outcome | null>;
  probes: ProbeGroup[];
  capMs?: number;
}

export interface ScheduleResult {
  ran: boolean;
  providersChecked: number;
  /** Names of checks and probe groups that were late, in the order they were started. */
  late: string[];
  integrations: IntegrationTransition[];
}

/** Applies one integration probe in its transaction. Three failures in a row open it ("down"); the next success closes it. */
function integrationStep(tx: HealthTx, name: string, reachable: boolean, at: Date): Promise<IntegrationTransition | null> {
  const outcome: Outcome = reachable ? { ok: true } : { ok: false, errorClass: "unreachable" };
  const key = `integration:${name}`;
  return tx.healthState.step(key, at, (prev) => {
    const step = applyOutcome({ failures: prev.consecutiveFailures, open: prev.alertState === "down", lastError: null }, outcome, "check");
    const transition = step.transition === "opened" || step.transition === "closed" ? step.transition : null;
    const written = step.open ? "down" : "up";
    return {
      next: { consecutiveFailures: step.failures, alertState: written, lastError: reachable ? null : "unreachable" },
      result: transition ? { name, key, transition, failures: step.failures, previous: prev.alertState, written } : null,
    };
  });
}

export async function runScheduledChecks(deps: ScheduleDeps): Promise<ScheduleResult> {
  const at = deps.now();
  if (!(await deps.claimClock(CLOCK_KEY, at, CHECK_EVERY_MS))) return { ran: false, providersChecked: 0, late: [], integrations: [] };

  const cap = deps.capMs ?? CHECK_CAP_MS;
  const late: string[] = [];
  const network = async <T>(name: string, work: Promise<T>): Promise<T | null> => {
    // A check that throws says nothing about its Provider or probe: no outcome, the same as a late one.
    // Wrapped, so a check with nothing to say (null) is not mistaken for a late one.
    const done = await withinCap(work.then((value) => ({ value }), () => ({ value: null })), cap);
    if (done === null) late.push(name);
    return done?.value ?? null;
  };

  const providerIds = await deps.providerIds();
  const [outcomes, groups] = await Promise.all([
    Promise.all(providerIds.map((providerId) => network(`provider:${providerId}`, deps.checkProvider(providerId)).then((outcome) => ({ providerId, outcome })))),
    Promise.all(deps.probes.map((group) => network(group.name, group.run()))),
  ]);

  await recordOutcomes(
    outcomes.flatMap(({ providerId, outcome }) => (outcome ? [{ providerId, outcome }] : [])),
    at,
    "check",
    deps.transact,
  );

  const integrations: IntegrationTransition[] = [];
  for (const probe of groups.flatMap((rows) => rows ?? [])) {
    if (probe.reachable === null) continue;
    try {
      const transition = await deps.transact((tx) => integrationStep(tx, probe.name, probe.reachable as boolean, at));
      if (transition) integrations.push(transition);
    } catch (error) {
      // The other probes' states and emails still go out. No name here: a media account's name stays out of the log.
      log.warn("integration result not recorded", { error: error instanceof Error ? error.name : "unknown" });
    }
  }
  if (late.length > 0) log.warn("scheduled checks late", { checks: late });
  return { ran: true, providersChecked: providerIds.length, late, integrations };
}
