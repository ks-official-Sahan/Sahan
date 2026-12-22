// Provider incidents, as pure rules (no storage, no Next.js). A Provider incident
// starts at its third failure in a row and ends at its next success. Only some
// error classes count: a rate limit (429) is a normal full quota, and a refusal or
// invalid reply is about the request, not the Provider. The app stores the state
// and calls these functions inside one transaction per Provider.

/** Failures in a row that open an incident. */
export const INCIDENT_AFTER = 3;

export type Outcome = { ok: true } | { ok: false; errorClass: string };

/** Error classes that count: timeouts, network errors, 5xx, and 401, 402, 403, 404. */
export function countsAsFailure(errorClass: string): boolean {
  if (errorClass === "timeout" || errorClass === "transport" || errorClass === "network" || errorClass === "unreachable") return true;
  const status = /^http_(\d{3})$/.exec(errorClass);
  if (!status) return false;
  const code = Number(status[1]);
  return (code >= 500 && code <= 599) || code === 401 || code === 402 || code === 403 || code === 404;
}

/** The outcome one attempt or check gives, or null when it says nothing about the Provider's health. */
export function outcomeOf(ok: boolean, errorClass?: string | null): Outcome | null {
  if (ok) return { ok: true };
  if (!errorClass || !countsAsFailure(errorClass)) return null;
  return { ok: false, errorClass };
}

export interface HealthState {
  failures: number;
  open: boolean;
}

export interface HealthStep extends HealthState {
  transition: "opened" | "closed" | null;
}

/** Applies one outcome. A null outcome changes nothing. */
export function nextHealth(prev: HealthState, outcome: Outcome | null): HealthStep {
  if (outcome === null) return { ...prev, transition: null };
  if (outcome.ok) return { failures: 0, open: false, transition: prev.open ? "closed" : null };
  const failures = prev.failures + 1;
  const opens = !prev.open && failures >= INCIDENT_AFTER;
  return { failures, open: prev.open || failures >= INCIDENT_AFTER, transition: opens ? "opened" : null };
}

/** A Purpose is down when it has Providers to try and every one of them has an open incident. */
export function purposeDown(providerIds: readonly string[], openIds: ReadonlySet<string>): boolean {
  return providerIds.length > 0 && providerIds.every((id) => openIds.has(id));
}
