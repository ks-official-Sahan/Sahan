import type { IdFilter } from "@/lib/chatbot/knowledge/tags";

// Feedback (GLOSSARY.md): words a client writes about working with Sahan.
// Pending until a developer or super admin Approves or Rejects it.

export const FEEDBACK_STATUSES = ["PENDING", "APPROVED", "REJECTED"] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

/** Delivery of one Feedback email; null when it was never sent. */
export type FeedbackEmailState = "PENDING" | "SENT" | "FAILED";
export type FeedbackEmailField = "notifyStatus" | "thanksStatus" | "approvedEmailStatus";

export interface FeedbackAvatar {
  accountId: string;
  publicId: string;
  url: string;
}

/** A newly stored avatar. `panel`: its account was added in the panel, so it may be removed before the row is saved. */
export type NewFeedbackAvatar = FeedbackAvatar & { panel?: boolean };

export interface FeedbackRow {
  id: string;
  name: string;
  email: string;
  roleLine: string | null;
  message: string;
  rating: number | null;
  serviceGroupId: string | null;
  serviceName: string | null;
  avatarAccountId: string | null;
  avatarPublicId: string | null;
  avatarUrl: string | null;
  status: FeedbackStatus;
  featured: boolean;
  sortOrder: number;
  spamScore: number;
  ipHash: string | null;
  userAgent: string | null;
  approvedById: string | null;
  approvedByName: string | null;
  approvedAt: Date | null;
  rejectedById: string | null;
  rejectedByName: string | null;
  rejectedAt: Date | null;
  notifyStatus: FeedbackEmailState | null;
  thanksStatus: FeedbackEmailState | null;
  approvedEmailStatus: FeedbackEmailState | null;
  /** Sent through a Feedback invite. Set by feedbackInvites.claim, never by the post itself. */
  invited: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/** What the public site may see. Never the email, IP hash or moderation fields. */
export interface PublicFeedback {
  id: string;
  name: string;
  roleLine: string | null;
  message: string;
  rating: number | null;
  serviceName: string | null;
  avatarUrl: string | null;
  featured: boolean;
  /** ISO string: the public cache round-trips through JSON. */
  createdAt: string;
}

export type NewFeedback = Pick<
  FeedbackRow,
  "name" | "email" | "roleLine" | "message" | "rating" | "serviceGroupId" | "status" | "spamScore" | "ipHash" | "userAgent" | "notifyStatus" | "thanksStatus" | "rejectedAt"
> & {
  avatar: NewFeedbackAvatar | null;
  /** Made by the caller when the write may wait in the queue (lib/neon/outbox). */
  id?: string;
  createdAt?: Date;
};

export const FEEDBACK_SORTS = ["newest", "oldest", "rating-desc", "rating-asc"] as const;
export type FeedbackSort = (typeof FEEDBACK_SORTS)[number];

export interface FeedbackListQuery {
  /** Omitted means every status. */
  status?: FeedbackStatus;
  search?: string;
  serviceGroupId?: string;
  featuredOnly?: boolean;
  ids?: IdFilter;
  sort: FeedbackSort;
  take: number;
  skip: number;
}

export type FeedbackMove = "up" | "down" | "top";

export interface FeedbackRepo {
  /**
   * An avatar on a panel account is kept only while that account exists; save
   * mediaAccounts.hold with it, in one transaction (lib/feedback/service.ts).
   */
  create(input: NewFeedback): Promise<FeedbackRow>;
  /** True when this email already sent this exact message since `since`. */
  hasRecentDuplicate(input: { email: string; message: string; since: Date }): Promise<boolean>;
  get(id: string): Promise<FeedbackRow | null>;
  list(query: FeedbackListQuery): Promise<{ rows: FeedbackRow[]; total: number }>;
  counts(): Promise<Record<FeedbackStatus, number>>;
  /** Approved Feedback: Featured first in sortOrder, then the rest newest first. */
  listPublic(take: number): Promise<PublicFeedback[]>;
  /** Featured Feedback in sortOrder, for the admin order panel. */
  listFeatured(): Promise<FeedbackRow[]>;
  /**
   * Moves rows not already in `to` into it, and returns only the rows that
   * changed, so a double click or a second admin never acts twice. Reject also
   * removes Featured.
   */
  setStatus(ids: string[], to: "APPROVED" | "REJECTED", actorId: string, now: Date): Promise<FeedbackRow[]>;
  /** Only Approved Feedback can be Featured; featuring puts it last in the order. False when nothing changed. */
  setFeatured(id: string, featured: boolean): Promise<boolean>;
  /** Moves a Featured row within the order. False when it is not Featured or cannot move. */
  move(id: string, direction: FeedbackMove): Promise<boolean>;
  setRoleLine(id: string, roleLine: string | null): Promise<boolean>;
  /** Replaces the avatar and returns the one it replaced. */
  setAvatar(id: string, avatar: FeedbackAvatar | null): Promise<{ previous: FeedbackAvatar | null } | null>;
  setEmailStatus(id: string, field: FeedbackEmailField, status: FeedbackEmailState): Promise<void>;
  /** Deletes and returns the deleted rows (for the trash snapshot). */
  delete(ids: string[]): Promise<FeedbackRow[]>;
  /** Rejected Feedback rejected before `cutoff`, oldest first. */
  expiredRejected(cutoff: Date, take: number): Promise<FeedbackRow[]>;
}

/** The stored avatar of a row, if it has one. */
export function avatarOf(row: Pick<FeedbackRow, "avatarAccountId" | "avatarPublicId" | "avatarUrl">): FeedbackAvatar | null {
  if (!row.avatarAccountId || !row.avatarPublicId || !row.avatarUrl) return null;
  return { accountId: row.avatarAccountId, publicId: row.avatarPublicId, url: row.avatarUrl };
}

/** The order after one move, or null when the row is not in it or cannot move. Pure, so it is unit-tested. */
export function reorder(ids: readonly string[], id: string, direction: FeedbackMove): string[] | null {
  const index = ids.indexOf(id);
  if (index < 0) return null;
  const target = direction === "top" ? 0 : direction === "up" ? index - 1 : index + 1;
  if (target < 0 || target >= ids.length || target === index) return null;
  const next = ids.filter((other) => other !== id);
  next.splice(target, 0, id);
  return next;
}
