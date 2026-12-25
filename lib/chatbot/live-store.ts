import "server-only";

import { createHash } from "node:crypto";

import type { ChatMessageInput, ChatSessionInput } from "@sahan-sac/chat-kit/adapter";
import type { ChatTurn } from "@sahan-sac/chat-kit/types";

import { kv } from "@/lib/cache/redis";
import { TAGS } from "@/lib/cache/tags";
import { repos } from "@/lib/data";
import { isDbUnavailable } from "@/lib/data/prisma/errors";
import { keepSealed, kept, readSealed } from "@/lib/neon/kept";
import { saver, type Write } from "@/lib/neon/outbox";
import { databaseResting } from "@/lib/neon/rest";

import type { ConversationStore } from "./open-conversation";
import { messageRow, sessionRow } from "./session";

// Where a chat request reads and stores its conversation. Normally that is the
// database. While it rests or does not answer, the last turns are kept
// encrypted in Redis, so the chatbot still remembers them, and the messages go
// to the queue (lib/neon/outbox.ts).

/** What the AI is given of a conversation. */
const TURNS = 10;
/** Much longer than a queued message waits for the database. */
const TTL_SECONDS = 86_400;

interface LiveConversation {
  messagesCount: number;
  turns: ChatTurn[];
}

const liveKey = (sessionId: string) => `chat:live:${createHash("sha256").update(sessionId).digest("hex")}`;

export interface LiveChatStore extends ConversationStore {
  /** `createdAt` is when the message was sent, which is before the row is written. */
  addMessage(input: ChatMessageInput): Promise<void>;
}

/** One store for each request: it decides once which of the two is used. */
/** Nothing, for a read the database did not answer. Any other error is still thrown. */
function orNothing(error: unknown): never[] {
  if (!isDbUnavailable(error)) throw error;
  return [];
}

export function liveChatStore(session: ChatSessionInput): LiveChatStore {
  const save = saver("chat");
  let live: Promise<boolean> | null = null;
  const isLive = () => (live ??= databaseResting("chat"));
  const read = () => readSealed<LiveConversation>(liveKey(session.sessionId));
  const write = (conversation: LiveConversation) => keepSealed(liveKey(session.sessionId), conversation, TTL_SECONDS);

  /** The database's answer, or the live one while it rests or does not answer. */
  async function either<T>(fromDatabase: () => Promise<T>, fromLive: () => Promise<T>): Promise<T> {
    if (await isLive()) return fromLive();
    try {
      return await fromDatabase();
    } catch (error) {
      if (!isDbUnavailable(error)) throw error;
      live = Promise.resolve(true);
      return fromLive();
    }
  }

  return {
    getRecentMessages: (sessionId, limit = TURNS) =>
      either(
        () => repos.chat.recentMessages(sessionId, limit),
        async () => {
          const conversation = await read();
          if (conversation) return conversation.turns;
          // Started before the database rested: read once, then kept.
          // A database that does not answer costs the visitor the earlier turns, not the answer.
          const turns = (await repos.chat.recentMessages(sessionId, limit).catch(orNothing)).map(({ role, content }) => ({ role, content }) as ChatTurn);
          await write({ messagesCount: turns.length, turns });
          return turns;
        },
      ),

    upsertSession: (input) =>
      either(
        () => repos.chat.upsertSession(sessionRow(input)),
        async () => {
          const conversation = await read();
          if (conversation) return conversation;
          // The id alone proves nothing, so a conversation in the database must be recognised as taken.
          const taken = await kept("chat", ["chat-sessions"], [TAGS.neonRest], async () => new Set(await repos.chat.sessionIds())).catch(orNothing);
          if (new Set(taken).has(input.sessionId)) return { messagesCount: 1 };
          const started: LiveConversation = { messagesCount: 0, turns: [] };
          await write(started);
          return started;
        },
      ),

    async addMessage(input) {
      const add: Write = ["chat", "addMessage", { ...messageRow(input), createdAt: new Date() }];
      // A queued message brings its session along: the row may not exist, or be gone, when the queue is saved.
      const stored = (await isLive()) ? await save(["chat", "upsertSession", sessionRow(session)], add) : await save(add);
      if (stored) return;
      const conversation = (await read()) ?? { messagesCount: 0, turns: [] };
      const turn = { role: input.role, content: input.content } as ChatTurn;
      await write({ messagesCount: conversation.messagesCount + 1, turns: [...conversation.turns, turn].slice(-TURNS) });
    },
  };
}
