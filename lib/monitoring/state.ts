import type { CheckResult } from "./types";

// Pure state machine for one Monitor. A Monitor goes DOWN only after
// DOWN_AFTER consecutive failures, and comes back UP on the first pass.
// A "pending" result (a build or run still in progress) is neither: the
// status and the failure count stay as they were.

export const DOWN_AFTER = 2;

export type MonitorStatusValue = "UP" | "DOWN" | "UNKNOWN";
export type Transition = "down" | "recovered" | null;

export interface MonitorState {
  status: MonitorStatusValue;
  consecutiveFailures: number;
}

export function nextState(prev: MonitorState, result: Pick<CheckResult, "ok" | "pending">): MonitorState & { transition: Transition } {
  if (result.pending) return { ...prev, transition: null };

  if (result.ok) {
    // Recovery is an event only when the Monitor was DOWN. UNKNOWN to UP is silent.
    return { status: "UP", consecutiveFailures: 0, transition: prev.status === "DOWN" ? "recovered" : null };
  }

  const failures = prev.consecutiveFailures + 1;
  if (failures >= DOWN_AFTER && prev.status !== "DOWN") {
    return { status: "DOWN", consecutiveFailures: failures, transition: "down" };
  }
  // One failure does not change an UP Monitor (or an UNKNOWN one).
  return { status: prev.status === "DOWN" ? "DOWN" : prev.status, consecutiveFailures: failures, transition: null };
}
