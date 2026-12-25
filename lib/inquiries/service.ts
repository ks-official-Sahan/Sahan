import "server-only";

import { randomUUID } from "node:crypto";

import type { IdFilter } from "@/lib/chatbot/knowledge/tags";
import { repos } from "@/lib/data";
import type { InquiryRow, NewInquiry } from "@/lib/data/inquiries";

/** A repeat of the same message from the same email and IP within this time is a duplicate. */
export const DUPLICATE_WINDOW_MS = 10 * 60 * 1000;

export interface CreateInquiryInput {
  name: string;
  email: string;
  phone?: string;
  topic?: string;
  message: string;
  source: "contact-form" | "chatbot" | "privacy-request";
  ipHash?: string;
  userAgent?: string;
  pagePath?: string;
  spamScore: number;
}

function fields(input: CreateInquiryInput): NewInquiry {
  return {
    name: input.name,
    email: input.email,
    phone: input.phone || null,
    topic: input.topic || null,
    message: input.message,
    source: input.source,
    ipHash: input.ipHash || null,
    userAgent: input.userAgent || null,
    pagePath: input.pagePath || null,
    spamScore: input.spamScore,
    status: input.spamScore > 50 ? "SPAM" : "NEW",
    emailStatus: "PENDING",
    autoReplyStatus: "PENDING",
  };
}

export async function createInquiry(input: CreateInquiryInput): Promise<InquiryRow> {
  return repos.inquiries.create(fields(input));
}

/**
 * A new lead with its id and time made here, so it can be emailed and held in
 * the queue (lib/neon/outbox) before the database stores it. `data` is what
 * the repository's create takes; `row` is the lead as it will be stored.
 */
export function draftInquiry(input: CreateInquiryInput, now = new Date()): { data: NewInquiry & { id: string; createdAt: Date }; row: InquiryRow } {
  const data = { ...fields(input), id: randomUUID(), createdAt: now };
  return { data, row: { ...data, notes: null, assigneeId: null, respondedAt: null, updatedAt: now } };
}

// Check for duplicates: same message + email within DUPLICATE_WINDOW_MS
export async function findRecentDuplicate(
  email: string,
  message: string,
  ipHash: string | undefined
): Promise<InquiryRow | null> {
  if (!ipHash) return null;

  return repos.inquiries.findRecentDuplicate({ email, message, ipHash, since: new Date(Date.now() - DUPLICATE_WINDOW_MS) });
}

export async function getInquiry(id: string) {
  return repos.inquiries.findDetail(id);
}

export async function listInquiries(
  filters?: {
    status?: "NEW" | "CONTACTED" | "CLOSED" | "SPAM";
    source?: string;
    search?: string;
    ids?: IdFilter;
    limit?: number;
    offset?: number;
  }
) {
  return repos.inquiries.list({
    status: filters?.status,
    source: filters?.source,
    search: filters?.search,
    ids: filters?.ids,
    limit: filters?.limit ?? 50,
    offset: filters?.offset ?? 0,
  });
}
