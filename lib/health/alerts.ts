import { periodWindow } from "@sahan-sac/ai-core/limits";
import { purposeDown } from "@sahan-sac/ai-core/incidents";

import type { OpenIncident } from "@/lib/data/ai-incidents";

import type { Transact } from "./record";

// Which alerts to send (#144). Pure decisions plus one conditional write each, so a
// transition is claimed exactly once: the state change and the claim are the same
// write. The sender runs after commit (lib/health/run.ts).

export interface PurposeProviders {
  purpose: string;
  /** The providers the request path would try for this purpose, minus none: the open incidents are applied here. */
  providerIds: string[];
}

export interface PurposeTransition {
  purpose: string;
  key: string;
  state: "down" | "recovered";
  providerIds: string[];
  /** alertState before and after this pass wrote it: a failed send puts `previous` back. */
  previous: string | null;
  written: string;
}

/** Purposes that lost their last working provider, or have one again. A purpose with no providers is left alone. */
export async function purposeAlerts(input: {
  purposes: readonly PurposeProviders[];
  open: readonly OpenIncident[];
  at: Date;
  transact: Transact;
}): Promise<PurposeTransition[]> {
  const openIds = new Set(input.open.map((incident) => incident.providerId));
  const transitions: PurposeTransition[] = [];
  for (const { purpose, providerIds } of input.purposes) {
    if (providerIds.length === 0) continue;
    const down = purposeDown(providerIds, openIds);
    const key = `purpose:${purpose}`;
    const transition = await input.transact((tx) =>
      tx.healthState.step(key, input.at, (prev) => {
        const change: PurposeTransition["state"] | null = down && prev.alertState !== "down" ? "down" : !down && prev.alertState === "down" ? "recovered" : null;
        const written = down ? "down" : "up";
        return {
          next: { consecutiveFailures: prev.consecutiveFailures, alertState: written, lastError: null },
          result: change ? { purpose, key, state: change, providerIds, previous: prev.alertState, written } : null,
        };
      }),
    );
    if (transition) transitions.push(transition);
  }
  return transitions;
}

/** One meter from ai-core's limitMeters, as far as the alert needs it. */
export interface LimitMeterInput {
  providerId: string;
  model: string | null;
  period: "daily" | "monthly";
  metric: "requests" | "tokens" | "cost";
  percent: number | null;
  state: "ok" | "near" | "reached" | "unknown";
}

export interface LimitAlert {
  key: string;
  provider: string;
  model: string | null;
  period: "daily" | "monthly";
  metric: LimitMeterInput["metric"];
  percent: number;
}

/** The meters at 80% or more, each with a key that changes when its period does: one email per limit and period. */
export function limitAlertsFrom(meters: readonly LimitMeterInput[], now: Date): LimitAlert[] {
  const window = periodWindow(now);
  const alerts: LimitAlert[] = [];
  for (const meter of meters) {
    if ((meter.state !== "near" && meter.state !== "reached") || meter.percent === null) continue;
    const start = meter.period === "daily" ? window.today : window.monthStart;
    const key = `limit:${meter.providerId}:${meter.model ?? ""}:${meter.period}:${meter.metric}:${start}`;
    alerts.push({ key, provider: meter.providerId, model: meter.model, period: meter.period, metric: meter.metric, percent: meter.percent });
  }
  return alerts;
}
