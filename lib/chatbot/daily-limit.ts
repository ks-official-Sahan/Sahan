import "server-only";

import { kv, kvBackend } from "@/lib/cache/redis";
import { repos } from "@/lib/data";
import { isDbUnavailable } from "@/lib/data/prisma/errors";
import type { ChatDailyRepo } from "@/lib/data/chat-daily";
import { log } from "@/lib/log";
import { kept } from "@/lib/neon/kept";
import { saver } from "@/lib/neon/outbox";
import { databaseResting } from "@/lib/neon/rest";

// The daily limit on AI replies for the whole site (ticket #169). Playground and test runs never call this.

/**
 * What /api/chat answers (status 503) when no AI reply can be given: the daily limit is reached, its count
 * cannot be read, or no Provider is available. `contact` tells the widget to show the contact options.
 */
export const CONTACT_FALLBACK = {
  error: "I can't answer right now, but you can still get in touch:",
  contact: true,
} as const;

/**
 * The same count without the database: what it held when the day's first question came, plus a shared counter.
 * When Redis does not answer either, the database is asked after all: an instance must not count for itself.
 */
async function claimInRedis(limit: number, repo: Pick<ChatDailyRepo, "claim" | "today">, now: Date): Promise<boolean> {
  const day = now.toISOString().slice(0, 10);
  const [before, count] = await Promise.all([
    kept("chat", ["chat-daily", day], [], () => repo.today(now)).catch(() => 0),
    kv.incr(`chat:daily:${day}`, 2 * 86_400),
  ]);
  if (kvBackend() === "upstash-degraded") return repo.claim(limit, now);
  if (before + count > limit) return false;
  // The admin's count catches up with the queue.
  await saver("chat")(["chatDaily", "claim", limit, now]).catch(() => null);
  return true;
}

/** Counts one AI reply. Call it just before the AI is asked; on false, answer CONTACT_FALLBACK and do not ask. */
export async function claimDailyReply(limit: number, repo: Pick<ChatDailyRepo, "claim" | "today"> = repos.chatDaily, now = new Date()): Promise<boolean> {
  try {
    if (await databaseResting("chat")) return await claimInRedis(limit, repo, now);
    try {
      return await repo.claim(limit, now);
    } catch (error) {
      if (!isDbUnavailable(error)) throw error;
      return await claimInRedis(limit, repo, now);
    }
  } catch (error) {
    log.error("chat daily count failed", { error: error instanceof Error ? error.name : "unknown" });
    return false;
  }
}
