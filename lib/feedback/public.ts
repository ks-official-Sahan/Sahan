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
/** The home section shows up to this many Featured, and hides below the minimum. */
export const HOME_FEEDBACK_MAX = 6;
export const HOME_FEEDBACK_MIN = 3;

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

/** The home section's Featured Feedback, or none when fewer than the minimum are Featured. */
export function homeFeedback(all: PublicFeedback[]): PublicFeedback[] {
  const featured = all.filter((item) => item.featured).slice(0, HOME_FEEDBACK_MAX);
  return featured.length >= HOME_FEEDBACK_MIN ? featured : [];
}
