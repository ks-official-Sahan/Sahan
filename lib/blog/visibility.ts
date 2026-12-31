// A scheduled post is public from its publishAt, but a cached read is filled
// before it is served: a post due after that fill would
// appear late. Cached reads therefore also fetch posts due within
// VISIBLE_AHEAD_MS, and isDue() drops the ones not yet due on every "use
// cache" fill (cached()'s `select`). blogPublishJob purges the copies and starts
// that new fill, at most 30 minutes after a post is due.

/** How far past now a cached read looks: covers a page built just before a post is due. blogPublishJob purges older copies. */
export const VISIBLE_AHEAD_MS = 20 * 60_000;

/** The `visibleAt` for a cached read. */
export const visibleAhead = (now = Date.now()): Date => new Date(now + VISIBLE_AHEAD_MS);

/**
 * True when a row a cached read returned is public now: no publishAt, or one
 * that has passed. Accepts the ISO string a Redis round trip leaves.
 */
export const isDue = (row: { publishAt: Date | string | null }, now = Date.now()): boolean =>
  row.publishAt === null || new Date(row.publishAt).getTime() <= now;
