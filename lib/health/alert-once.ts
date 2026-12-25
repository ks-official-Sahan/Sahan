import "server-only";

import type { Rendered } from "@sahan-sac/email-kit/layout";

import { kv } from "@/lib/cache/redis";
import { mailDevelopers } from "@/lib/email/developers";
import { log } from "@/lib/log";

/** Mails developers once per `key` in `ttlSeconds`. The claim is in Redis, so it works while the database is down. Never throws. */
export async function alertDevelopersOnce(key: string, ttlSeconds: number, message: Rendered): Promise<void> {
  const claim = `alert:${key}`;
  try {
    if (!(await kv.set(claim, 1, { nx: true, ttlSeconds }))) return;
    // Given back after a failed send, so the next run tries again.
    if (!(await mailDevelopers(message))) await kv.del(claim);
  } catch (error) {
    log.warn("developer alert not sent", { key, error: String(error) });
    await kv.del(claim).catch(() => 0);
  }
}
