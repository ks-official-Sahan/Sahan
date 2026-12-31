// Feedback invites (GLOSSARY.md): a single-use link asking one person for Feedback.

export type FeedbackInviteStatus = "OPEN" | "USED" | "EXPIRED" | "REVOKED";

export interface FeedbackInviteRow {
  id: string;
  name: string;
  email: string | null;
  note: string | null;
  serviceGroupId: string | null;
  serviceName: string | null;
  createdAt: Date;
  expiresAt: Date;
  usedAt: Date | null;
  revokedAt: Date | null;
  /** The Feedback it brought in; null once that is deleted. */
  feedbackId: string | null;
}

export type NewFeedbackInvite = Pick<FeedbackInviteRow, "name" | "email" | "note" | "serviceGroupId" | "expiresAt"> & { tokenHash: string; createdById: string };

export function inviteStatus(row: Pick<FeedbackInviteRow, "expiresAt" | "usedAt" | "revokedAt">, now: Date): FeedbackInviteStatus {
  if (row.usedAt) return "USED";
  if (row.revokedAt) return "REVOKED";
  return row.expiresAt.getTime() <= now.getTime() ? "EXPIRED" : "OPEN";
}

export interface FeedbackInviteRepo {
  create(input: NewFeedbackInvite): Promise<FeedbackInviteRow>;
  get(id: string): Promise<FeedbackInviteRow | null>;
  findByHash(tokenHash: string): Promise<FeedbackInviteRow | null>;
  /** Newest first. */
  list(page: { take: number; skip: number }): Promise<{ rows: FeedbackInviteRow[]; total: number }>;
  /** Revokes every unused invite to this email, except `exceptId`. */
  revokeUnusedTo(email: string, now: Date, exceptId?: string): Promise<void>;
  /** False when it was already used or revoked. */
  revoke(id: string, now: Date): Promise<boolean>;
  /** A new link and expiry for an unused, unrevoked invite. False when there is none. */
  renew(id: string, tokenHash: string, expiresAt: Date): Promise<boolean>;
  /**
   * Uses the link up for `feedbackId`, which must exist, and marks that
   * Feedback as invited. False when the link was not open at `now`: of two
   * posts at once, the row lock lets one through.
   */
  claim(tokenHash: string, feedbackId: string, now: Date): Promise<boolean>;
  /** Deletes invites used, expired or revoked before `cutoff`; returns how many. */
  prune(cutoff: Date): Promise<number>;
}
