import "server-only";

import { isDbUnavailable } from "@/lib/data";
import { log } from "@/lib/log";

/** Sign-in needs the database, so an outage says so. Nothing here depends on the account. */
export const DATABASE_DOWN = "The database is not answering, so sign-in does not work right now. Try again later.";

/** Runs a sign-in step; answers `down` when the database is unavailable. Everything else, redirects included, is thrown on. */
export async function unlessDatabaseDown<T>(step: () => Promise<T>, down: () => T): Promise<T> {
  try {
    return await step();
  } catch (error) {
    if (!isDbUnavailable(error)) throw error;
    log.error("sign-in failed: database unavailable");
    return down();
  }
}
