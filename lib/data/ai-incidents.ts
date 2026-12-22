import type { Outcome } from "@sahan-sac/ai-core/incidents";

// Provider incidents (#144): the open incident of each Provider, if any, and the
// state that opens and closes it. The database does not enforce one open incident per
// Provider; recordOutcome() must run inside a transaction (withTx), where it locks the
// Provider's state row first, so two outcomes that arrive together run one after the other.

export interface OpenIncident {
  providerId: string;
  startedAt: Date;
  lastError: string | null;
}

export type OutcomeSource = "request" | "check";

export interface AiIncidentRepo {
  /** Applies one outcome to a Provider and opens or closes its incident. Returns the transition, if any. */
  recordOutcome(providerId: string, outcome: Outcome, at: Date, source: OutcomeSource): Promise<"opened" | "closed" | null>;
  /** Every open incident, oldest first. */
  open(): Promise<OpenIncident[]>;
  /** Deletes closed incidents that ended before `before`. Returns the count. */
  pruneClosedBefore(before: Date): Promise<number>;
}
