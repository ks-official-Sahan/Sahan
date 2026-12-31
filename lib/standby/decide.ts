import type { StandbyState } from "@/lib/db/active";
import type { NeonBudget } from "@/lib/neon/budget";

// What the scheduled standby run does now. Pure: ./run.ts reads the state and
// the two usage reports.

const HOUR = 3_600_000;
/** Once a day: shorter than 24 h, so a daily schedule never skips a day. */
export const COPY_EVERY_MS = 20 * HOUR;
/** While the active database runs low, so little is missing if it stops before the switch. */
export const COPY_LOW_EVERY_MS = 6 * HOUR;
/** Longer than a function may run (60 s): the run that started this switch is gone. */
export const SWITCH_STALE_MS = 2 * 60_000;

export type Step = "none" | "copy" | "switch" | "recover";

export interface Usage {
  budget: NeonBudget;
  /** When it was reported. */
  at: number;
}

const roomy = (usage: Usage) => usage.budget.level === "normal" && !usage.budget.hold;

export function nextStep(state: StandbyState, usage: { primary: Usage | null; backup: Usage | null }, now: number): Step {
  if (state.switching) return now - state.switching.at > SWITCH_STALE_MS ? "recover" : "none";
  const { primary, backup } = usage;

  if (state.active === "backup") {
    // Back as soon as a report made after the switch shows room: a new period, or a larger plan.
    if (primary && primary.at > state.since && roomy(primary)) return "switch";
    // The primary is out of hours: waking it for a copy would spend what it has left.
    return "none";
  }
  // Without a report the standby is taken as free: it is used for the copies only.
  if (primary?.budget.hold && !backup?.budget.hold) return "switch";
  const every = primary && !roomy(primary) ? COPY_LOW_EVERY_MS : COPY_EVERY_MS;
  return !state.copy || now - state.copy.at > every ? "copy" : "none";
}
