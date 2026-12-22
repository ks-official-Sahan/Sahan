import "server-only";

import { repos } from "@/lib/data";
import type { ChatDailyRepo } from "@/lib/data/chat-daily";
import { log } from "@/lib/log";

// The daily limit on AI replies for the whole site (ticket #169). Playground and test runs never call this.

/**
 * What /api/chat answers (status 503) when no AI reply can be given: the daily limit is reached, its count
 * cannot be read, or no Provider is available. `contact` tells the widget to show the contact options.
 */
export const CONTACT_FALLBACK = {
  error: "I can't answer right now, but you can still get in touch:",
  contact: true,
} as const;

/** Counts one AI reply. Call it just before the AI is asked; on false, answer CONTACT_FALLBACK and do not ask. */
export async function claimDailyReply(limit: number, repo: Pick<ChatDailyRepo, "claim"> = repos.chatDaily, now = new Date()): Promise<boolean> {
  try {
    return await repo.claim(limit, now);
  } catch (error) {
    log.error("chat daily count failed", { error: error instanceof Error ? error.name : "unknown" });
    return false;
  }
}
