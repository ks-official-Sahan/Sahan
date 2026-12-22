// The conversations list row (admin), shared by the app's server page, its
// sessions API route and the client list. Only what the table
// shows: never message bodies — `messagesCount` is kept denormalized on the
// session row for exactly this.

export interface ChatSessionSummary {
  id: string;
  sessionId: string;
  messagesCount: number;
  createdAt: string;
  capturedLead: boolean;
  inquiry: { id: string; email: string; status: string } | null;
}

/** Conversations with at least one reply that had no answer, or that the visitor marked not helpful. */
export const CHAT_SESSION_FILTERS = ["unanswered", "badly-rated"] as const;
export type ChatSessionFilter = (typeof CHAT_SESSION_FILTERS)[number];

export const CHAT_SESSIONS_PAGE_SIZE = 50;
export const CHAT_SESSIONS_MAX_LIMIT = 100;

/** Clamps untrusted limit/offset query values to a safe window; an unknown filter is left out. */
export function parseChatSessionListParams(source: { get(name: string): string | null }): {
  limit: number;
  offset: number;
  filter?: ChatSessionFilter;
} {
  const limit = Number.parseInt(source.get("limit") ?? "", 10);
  const offset = Number.parseInt(source.get("offset") ?? "", 10);
  const filter = CHAT_SESSION_FILTERS.find((name) => name === source.get("filter"));
  return {
    limit: Number.isInteger(limit) ? Math.min(CHAT_SESSIONS_MAX_LIMIT, Math.max(1, limit)) : CHAT_SESSIONS_PAGE_SIZE,
    offset: Number.isInteger(offset) ? Math.min(100_000, Math.max(0, offset)) : 0,
    ...(filter ? { filter } : {}),
  };
}
