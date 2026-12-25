// Alert and check state that no other table holds (#144): one row per integration,
// one per Purpose, one per limit alert, and the clock of the scheduled checks.

export interface HealthRow {
  consecutiveFailures: number;
  alertState: string | null;
}

export interface HealthStateRepo {
  /**
   * Call inside a transaction (withTx): locks the key's row, lets `decide` read it,
   * and writes the `next` values. Two runs that reach the same row run one after the other.
   */
  step<T>(key: string, at: Date, decide: (prev: HealthRow) => { next: HealthRow & { lastError: string | null }; result: T }): Promise<T>;
  /** A one-time claim: true for the first caller only. One insert, so it is atomic. */
  claim(key: string, at: Date): Promise<boolean>;
  /** Gives a claim back, so a failed send is tried again on the next run. */
  release(key: string): Promise<void>;
  /** Puts `alertState` back to `to`, only while it still holds `from`: a failed send is then announced again by the next pass. */
  restore(key: string, from: string, to: string | null): Promise<void>;
  /** Deletes limit-alert claims alerted before `before`. Never the clock, Purpose or integration rows. */
  pruneLimitAlertsBefore(before: Date): Promise<number>;
  /** The last scheduled result of each integration: failing or not, how many in a row, and when it was checked. */
  integrationResults(): Promise<Array<{ name: string; failures: number; checkedAt: Date | null }>>;
  /** The last error a key recorded with `step`, or null. */
  lastError(key: string): Promise<string | null>;
  /** True when no claim on this key happened within `everyMs`. One statement, so two overlapping runs cannot both get true. */
  claimClock(key: string, at: Date, everyMs: number): Promise<boolean>;
}
