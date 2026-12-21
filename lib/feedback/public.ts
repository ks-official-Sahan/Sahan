import "server-only";

import { cached } from "@/lib/cache/cached";
import { loadOrNull } from "@/lib/cache/fallback";
import { TAGS } from "@/lib/cache/tags";
import { repos } from "@/lib/data";
import type { PublicFeedback } from "@/lib/data/feedback";
import { log } from "@/lib/log";

// What the site shows of Feedback. Only public fields are read: the cached
// payload never holds an email, IP hash or moderation detail.

/** The most the /feedback page lists. */
export const FEEDBACK_PAGE_LIMIT = 200;
/** The home, works and about sections show up to this many Featured. */
export const HOME_FEEDBACK_MAX = 6;

const readApproved = cached(() => repos.feedback.listPublic(FEEDBACK_PAGE_LIMIT), ["feedback", "public"], { tags: [TAGS.feedback] });

/** Every Approved Feedback: Featured first in their order, then newest first. Empty when the database is unreachable. */
// Unlike page content, Feedback is a side section: a failed read at runtime
// hides it instead of failing the home and /feedback pages.
export async function getApprovedFeedback(): Promise<PublicFeedback[]> {
  const onError = (error: unknown) => log.warn("feedback read failed", { error: String(error) });
  try {
    return (await loadOrNull(readApproved, { onError })) ?? [];
  } catch (error) {
    onError(error);
    return [];
  }
}

/** Featured Feedback for the home, works and about sections; with none, the section invites the first entry. */
export function homeFeedback(all: PublicFeedback[]): PublicFeedback[] {
  return all.filter((item) => item.featured).slice(0, HOME_FEEDBACK_MAX);
}
