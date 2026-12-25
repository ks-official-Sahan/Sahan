import "server-only";

import { after } from "next/server";

/**
 * For a route listed under supportsCancellation in vercel.json: when the admin
 * leaves, Vercel aborts `request.signal` and may end the function at once. This
 * keeps the function until the run has stopped, so its request log entry, its
 * limit correction and anything it was saving are still written. Call it as the
 * run starts: work registered after the admin left is not promised.
 */
export function keepRunning<T>(run: Promise<T>): Promise<T> {
  after(run.then(() => undefined, () => undefined));
  return run;
}
