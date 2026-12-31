export interface ChatSessionRow {
  id: string;
  /** Client-generated opaque id. */
  sessionId: string;
  ipHash: string | null;
  userAgent: string | null;
  pagePath: string | null;
  inquiryId: string | null;
  messagesCount: number;
  capturedLead: boolean;
  createdAt: Date;
}

export interface ChatMessageRow {
  id: string;
  sessionId: string;
  role: string;
  content: string;
  tokens: number | null;
  latencyMs: number | null;
  createdAt: Date;
}

/** One message as the conversation page shows it. The reply columns are null on visitor messages and on older replies. */
export interface ChatConversationMessageRow extends ChatMessageRow {
  provider: string | null;
  model: string | null;
  /** Untrusted JSON; read it with lib/chatbot/conversation.ts. */
  sources: unknown;
  answered: boolean | null;
  search: string | null;
  searchNote: string | null;
  rating: number | null;
}

export interface ChatConversationRow {
  sessionId: string;
  pagePath: string | null;
  capturedLead: boolean;
  leadName: string | null;
  leadContact: string | null;
  createdAt: Date;
  inquiry: { id: string; name: string; email: string; status: string } | null;
  /** Oldest first. */
  messages: ChatConversationMessageRow[];
}

/** What an assistant reply was based on. Left out for a visitor's message. */
export interface ChatReplyFacts {
  sources?: readonly { title: string; url: string }[];
  answered?: boolean | null;
  search?: string | null;
  searchNote?: string | null;
}

export interface ChatSearchCount {
  search: string;
  searchNote: string | null;
  replies: number;
}

export interface ChatSessionListRow {
  id: string;
  sessionId: string;
  messagesCount: number;
  capturedLead: boolean;
  createdAt: Date;
  inquiry: { id: string; email: string; status: string } | null;
}

export interface ChatTrainingRow {
  id: string;
  category: string;
  question: string;
  answer: string;
  priority: number;
  isActive: boolean;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type ChatTrainingInput = Pick<ChatTrainingRow, "category" | "question" | "answer" | "priority" | "isActive">;

export interface ChatRepo {
  /** Creates the session on first use; returns the existing one otherwise. */
  upsertSession(input: { sessionId: string; ipHash: string | null; userAgent: string | null; pagePath: string | null }): Promise<ChatSessionRow>;
  /** Stores one message and bumps the session's message count. */
  addMessage(input: Pick<ChatMessageRow, "sessionId" | "role" | "content" | "tokens" | "latencyMs"> & { id?: string; createdAt?: Date; provider?: string | null; model?: string | null } & ChatReplyFacts): Promise<ChatMessageRow>;
  /** The ids of the newest 20,000 conversations. */
  sessionIds(): Promise<string[]>;
  /** The last `limit` messages, oldest first. */
  recentMessages(sessionId: string, limit: number): Promise<ChatMessageRow[]>;
  linkInquiry(sessionId: string, inquiryId: string): Promise<void>;
  /** Newest first, no message bodies. */
  listSessions(options: { limit: number; offset: number; filter?: "unanswered" | "badly-rated" }): Promise<ChatSessionListRow[]>;
  /** One conversation with its last `messageLimit` messages. */
  findConversation(sessionId: string, messageLimit: number): Promise<ChatConversationRow | null>;
  /** Sets or changes the rating of one assistant reply. False when there is no such reply. */
  rateReply(id: string, rating: 1 | -1): Promise<boolean>;
  /** How many replies since `since` each search found the Knowledge for, by its note, most first. */
  searchCounts(since: Date): Promise<ChatSearchCount[]>;
  /** Unanswered or badly rated replies the weekly job has not used, newest first, each with the visitor message before it. `person` is the IP hash, or the session when none is known. */
  unreviewedReplies(limit: number): Promise<{ id: string; person: string; question: string | null }[]>;
  /** Marks replies as used and returns the ids this call marked, so two runs never both get one. */
  claimReviewed(ids: readonly string[], at: Date): Promise<string[]>;
  /** Deletes the session; its messages cascade. False when it did not exist. */
  deleteSession(sessionId: string): Promise<boolean>;
  /** Conversations whose last message is before `cutoff` and that no lead is linked to. */
  countExpired(cutoff: Date): Promise<number>;
  /** Deletes at most `limit` of those with their messages, oldest first. Never one linked to a lead. */
  deleteExpired(cutoff: Date, limit: number): Promise<number>;
}

export interface ChatTrainingRepo {
  /** Highest priority first, then newest. */
  list(options: { active?: boolean; category?: string; limit: number; offset: number }): Promise<ChatTrainingRow[]>;
  find(id: string): Promise<ChatTrainingRow | null>;
  findMany(ids: readonly string[]): Promise<ChatTrainingRow[]>;
  create(input: ChatTrainingInput & { createdById: string }): Promise<ChatTrainingRow>;
  update(id: string, input: ChatTrainingInput): Promise<ChatTrainingRow>;
  delete(id: string): Promise<void>;
}
