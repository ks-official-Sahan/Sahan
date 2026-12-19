import "server-only";

import { after } from "next/server";

import { repos } from "@/lib/data";
import type { FeedbackAvatar, FeedbackRow } from "@/lib/data/feedback";
import { scoreSpam, SPAM_THRESHOLD } from "@/lib/inquiries/spam";
import { log } from "@/lib/log";
import type { FeedbackFormData } from "./schema";
import { notifyModerators, sendThanks } from "./notify";

const DUPLICATE_WINDOW_MS = 24 * 60 * 60 * 1000;

export type SubmitOutcome = { kind: "created"; feedback: FeedbackRow } | { kind: "duplicate" } | { kind: "spam" };

/**
 * Stores a Feedback submission. Spam is kept as Rejected and sends no email,
 * so the 30-day prune clears it. A repeat of the same email and message in
 * 24h is refused whatever the IP. Emails go out after the response.
 */
export async function submitFeedback(
  data: FeedbackFormData,
  meta: { ipHash: string | null; userAgent: string | null; avatar: FeedbackAvatar | null },
  now = new Date(),
): Promise<SubmitOutcome> {
  if (await repos.feedback.hasRecentDuplicate({ email: data.email, message: data.message, since: new Date(now.getTime() - DUPLICATE_WINDOW_MS) })) {
    return { kind: "duplicate" };
  }
  const spamScore = scoreSpam({ email: data.email, message: data.message });
  const spam = spamScore >= SPAM_THRESHOLD;
  const feedback = await repos.feedback.create({
    name: data.name,
    email: data.email,
    roleLine: data.roleLine,
    message: data.message,
    rating: data.rating,
    serviceGroupId: data.serviceGroupId,
    status: spam ? "REJECTED" : "PENDING",
    rejectedAt: spam ? now : null,
    spamScore,
    ipHash: meta.ipHash,
    userAgent: meta.userAgent,
    notifyStatus: spam ? null : "PENDING",
    thanksStatus: spam ? null : "PENDING",
    avatar: meta.avatar,
  });
  if (spam) return { kind: "spam" };

  after(async () => {
    await Promise.all([
      notifyModerators(feedback).catch((error) => log.error("feedback notify failed", { id: feedback.id, error: String(error) })),
      sendThanks(feedback).catch((error) => log.error("feedback thanks failed", { id: feedback.id, error: String(error) })),
    ]);
  });
  return { kind: "created", feedback };
}
