// The site's count of AI replies to visitors, one row per UTC day (ticket #169, spec #150).

export interface ChatDailyRepo {
  /** Adds one to today's count in one statement. False when the count is already at the limit. */
  claim(limit: number, now: Date): Promise<boolean>;
  /** Today's count; 0 when nobody has asked yet. */
  today(now: Date): Promise<number>;
}
