import type { ChatSessionInput, ChatStore } from "@sahan-sac/chat-kit/adapter";
import type { ChatTurn } from "@sahan-sac/chat-kit/types";

import { ownedConversations, signConversationCookie } from "./conversation-cookie";

export interface OpenedConversation {
  /** Whether this turn may be added to the conversation. */
  mayStore: boolean;
  /** The new cookie, when this request starts the conversation. */
  cookie?: string;
}

export interface ConversationStore extends Pick<ChatStore, "getRecentMessages"> {
  upsertSession(input: ChatSessionInput): Promise<{ messagesCount: number }>;
}

/**
 * The conversation for one message. Its turns are read, and the message is added, only for the browser that
 * started it: the id alone proves nothing. Anyone else gets an answer without history that is not stored.
 * `history` is separate because the Knowledge search needs it before the session row is there.
 * shortcut: a browser that refuses cookies has no history and only its first message is stored.
 */
export function openConversation(
  session: ChatSessionInput,
  { cookie, secret }: { cookie: string | undefined; secret: string | undefined },
  store: ConversationStore,
): { history: Promise<ChatTurn[]>; opened: Promise<OpenedConversation> } {
  const owned = secret !== undefined && ownedConversations(cookie, secret).includes(session.sessionId);
  return {
    history: owned ? store.getRecentMessages(session.sessionId, 10) : Promise.resolve([]),
    opened: store.upsertSession(session).then(({ messagesCount }) => {
      if (messagesCount > 0) return { mayStore: owned };
      return { mayStore: true, ...(secret ? { cookie: signConversationCookie(session.sessionId, secret, cookie) } : {}) };
    }),
  };
}
