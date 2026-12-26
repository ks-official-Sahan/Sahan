// Strict-limit counters (ticket #152, spec 9). One row per provider, window kind and window start.
// The repository owns the atomic step: a reservation either takes its amount in every window or in none.

/** One window of a reservation: its limit (null = not limited on that metric) and the outside use it starts from. */
export interface StrictReserveWindow {
  kind: "minute" | "day" | "month" | "total";
  start: Date;
  requestLimit: number | null;
  tokenLimit: number | null;
  /** Tokens used outside this app, counted before the token limit. Total only. */
  offset: number;
  /** A limit in another unit (Cloudflare's neurons): its own counter row, and the amount this call takes in that unit. */
  other?: { counterId: string; amount: number };
}

export interface AiStrictRepo {
  /** Takes `requests` and `tokens` in every window, all or none. False when any window would pass its limit. */
  reserve(providerId: string, windows: readonly StrictReserveWindow[], amount: { requests: number; tokens: number }, now: Date): Promise<boolean>;
  /** Corrects the same rows a reservation touched by the difference between reported and reserved tokens. */
  settle(providerId: string, windows: readonly Pick<StrictReserveWindow, "kind" | "start">[], deltaTokens: number, now: Date): Promise<void>;
  /** The counters of the given windows (what the screen shows as used). Windows with no row yet read as zero. */
  counters(providerId: string, windows: ReadonlyArray<{ kind: StrictReserveWindow["kind"]; start: Date }>): Promise<Array<{ kind: string; start: Date; requests: number; tokens: number }>>;
  /** Deletes minute, day and month rows that have finished. Totals are never pruned. Returns how many. */
  pruneFinished(now: Date): Promise<number>;
}
