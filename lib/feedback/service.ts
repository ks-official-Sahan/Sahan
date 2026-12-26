import "server-only";

import { randomUUID } from "node:crypto";

import { after } from "next/server";

import { kv, kvBackend } from "@/lib/cache/redis";
import { repos } from "@/lib/data";
import type { FeedbackRow, NewFeedback, NewFeedbackAvatar } from "@/lib/data/feedback";
import { alreadySent, sentKey } from "@/lib/inquiries/duplicate";
import { scoreSpam, SPAM_THRESHOLD } from "@/lib/inquiries/spam";
import { log } from "@/lib/log";
import { saver } from "@/lib/neon/outbox";
import { databaseResting } from "@/lib/neon/rest";
import type { FeedbackFormData } from "./schema";
import { notifyModerators, sendThanks } from "./notify";

const DUPLICATE_WINDOW_MS = 24 * 60 * 60 * 1000;

const liveDeps = {
  hasRecentDuplicate: (input: { email: string; message: string; since: Date }) => repos.feedback.hasRecentDuplicate(input),
  saver,
  databaseResting,
  kv,
  kvBackend,
  notifyModerators,
  sendThanks,
  after,
};
export type SubmitFeedbackDeps = typeof liveDeps;

export type SubmitOutcome = { kind: "created"; feedback: FeedbackRow } | { kind: "duplicate" } | { kind: "spam" };

/**
 * Stores a Feedback submission. Spam is kept as Rejected and sends no email,
 * so the 30-day prune clears it. A repeat of the same email and message in
 * 24h is refused whatever the IP. Emails go out after the response.
 * While the database rests or does not answer, the row waits in the queue
 * (lib/neon/outbox), Redis answers the duplicate check, and the emails still go out.
 */
export async function submitFeedback(
  data: FeedbackFormData,
  meta: { ipHash: string | null; userAgent: string | null; avatar: NewFeedbackAvatar | null },
  now = new Date(),
  deps: SubmitFeedbackDeps = liveDeps,
): Promise<SubmitOutcome> {
  const sent = sentKey("feedback", data.email, data.message);
  const inDatabase = () => deps.hasRecentDuplicate({ email: data.email, message: data.message, since: new Date(now.getTime() - DUPLICATE_WINDOW_MS) });
  if (await alreadySent(sent, DUPLICATE_WINDOW_MS / 1000, inDatabase, deps)) return { kind: "duplicate" };

  const spamScore = scoreSpam({ email: data.email, message: data.message });
  const spam = spamScore >= SPAM_THRESHOLD;
  // The id and the time are made here, so the row is the same whenever the queue stores it.
  const input: NewFeedback & { id: string; createdAt: Date } = {
    id: randomUUID(),
    createdAt: now,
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
  };
  // One writer: once the row is queued, the email status writes are queued behind it.
  const save = deps.saver("forms");
  let saved: unknown[] | null;
  try {
    // The hold and the row commit together, so the avatar's account cannot be removed in between.
    // Applied from the queue after a removal, the row is saved without the avatar.
    saved = meta.avatar?.panel ? await save(["mediaAccounts", "hold", meta.avatar.accountId], ["feedback", "create", input]) : await save(["feedback", "create", input]);
  } catch (error) {
    // A retry must not be answered as a duplicate of a post that was never stored.
    await deps.kv.del(sent).catch(() => 0);
    throw error;
  }
  if (spam) return { kind: "spam" };

  const { avatar, ...row } = input;
  // Queued: the row as the database will hold it. The emails use nothing the database adds.
  const feedback: FeedbackRow = (saved?.at(-1) as FeedbackRow | undefined) ?? {
    ...row,
    serviceName: null,
    avatarAccountId: avatar?.accountId ?? null,
    avatarPublicId: avatar?.publicId ?? null,
    avatarUrl: avatar?.url ?? null,
    featured: false,
    sortOrder: 0,
    approvedById: null,
    approvedByName: null,
    approvedAt: null,
    rejectedById: null,
    rejectedByName: null,
    approvedEmailStatus: null,
    updatedAt: now,
  };

  deps.after(async () => {
    await Promise.all([
      deps.notifyModerators(feedback, save).catch((error) => log.error("feedback notify failed", { id: feedback.id, error: String(error) })),
      deps.sendThanks(feedback, save).catch((error) => log.error("feedback thanks failed", { id: feedback.id, error: String(error) })),
    ]);
  });
  return { kind: "created", feedback };
}
