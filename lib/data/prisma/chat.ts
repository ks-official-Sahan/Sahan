import type { ChatRepo, ChatTrainingRepo } from "../chat";
import type { DbClient } from "./client";
import { table } from "./raw";

export function chatRepo(client: DbClient): ChatRepo {
  return {
    upsertSession(input) {
      // Nothing changes for an existing session; the upsert only returns it.
      return client.chatSession.upsert({ where: { sessionId: input.sessionId }, update: {}, create: input });
    },
    async addMessage({ sources, ...input }) {
      // The count bump and the insert are independent: one round trip of latency, not two.
      const [, message] = await Promise.all([
        client.chatSession.update({ where: { sessionId: input.sessionId }, data: { messagesCount: { increment: 1 } } }),
        client.chatMessage.create({ data: { ...input, ...(sources ? { sources: sources.map(({ title, url }) => ({ title, url })) } : {}) } }),
      ]);
      return message;
    },
    async recentMessages(sessionId, limit) {
      const rows = await client.chatMessage.findMany({ where: { sessionId }, orderBy: { createdAt: "desc" }, take: limit });
      return rows.reverse();
    },
    async sessionIds() {
      const rows = await client.chatSession.findMany({ select: { sessionId: true }, orderBy: { createdAt: "desc" }, take: 20_000 });
      return rows.map(({ sessionId }) => sessionId);
    },
    async linkInquiry(sessionId, inquiryId) {
      await client.chatSession.update({ where: { sessionId }, data: { inquiryId, capturedLead: true } });
    },
    async findConversation(sessionId, messageLimit) {
      const row = await client.chatSession.findUnique({
        where: { sessionId },
        select: {
          sessionId: true,
          pagePath: true,
          capturedLead: true,
          leadName: true,
          leadContact: true,
          createdAt: true,
          inquiry: { select: { id: true, name: true, email: true, status: true } },
          messages: { orderBy: { createdAt: "desc" }, take: messageLimit },
        },
      });
      return row && { ...row, messages: row.messages.reverse() };
    },
    async rateReply(id, rating) {
      const { count } = await client.chatMessage.updateMany({ where: { id, role: "assistant" }, data: { rating, ratedAt: new Date() } });
      return count > 0;
    },
    listSessions({ limit, offset, filter }) {
      const reply = filter && { role: "assistant", ...(filter === "unanswered" ? { answered: false } : { rating: -1 }) };
      return client.chatSession.findMany({
        ...(reply ? { where: { messages: { some: reply } } } : {}),
        select: {
          id: true,
          sessionId: true,
          messagesCount: true,
          createdAt: true,
          capturedLead: true,
          inquiry: { select: { id: true, email: true, status: true } },
        },
        orderBy: { createdAt: "desc" },
        take: limit,
        skip: offset,
      });
    },
    async searchCounts(since) {
      const groups = await client.chatMessage.groupBy({
        by: ["search", "searchNote"],
        where: { role: "assistant", search: { not: null }, createdAt: { gte: since } },
        _count: { _all: true },
      });
      return groups.map(({ search, searchNote, _count }) => ({ search: search!, searchNote, replies: _count._all })).sort((a, b) => b.replies - a.replies);
    },
    unreviewedReplies(limit) {
      const messages = table("chat_messages");
      return client.$queryRaw<{ id: string; person: string; question: string | null }[]>`
        SELECT r."id", COALESCE(s."ipHash", r."sessionId") AS "person", q."content" AS "question"
        FROM ${messages} r
        JOIN ${table("chat_sessions")} s ON s."sessionId" = r."sessionId"
        LEFT JOIN LATERAL (
          SELECT u."content" FROM ${messages} u
          WHERE u."sessionId" = r."sessionId" AND u."role" = 'user' AND u."createdAt" <= r."createdAt"
          ORDER BY u."createdAt" DESC LIMIT 1
        ) q ON true
        WHERE r."role" = 'assistant' AND r."reviewedAt" IS NULL AND (r."answered" = false OR r."rating" = -1)
        ORDER BY r."createdAt" DESC, r."id" DESC
        LIMIT ${limit}`;
    },
    async claimReviewed(ids, at) {
      const rows = await client.chatMessage.updateManyAndReturn({ where: { id: { in: [...ids] }, reviewedAt: null }, data: { reviewedAt: at }, select: { id: true } });
      return rows.map(({ id }) => id);
    },
    async deleteSession(sessionId) {
      const { count } = await client.chatSession.deleteMany({ where: { sessionId } });
      return count > 0;
    },
    countExpired(cutoff) {
      // Every message touches updatedAt, so it is never earlier than the last message.
      return client.chatSession.count({ where: { inquiryId: null, updatedAt: { lt: cutoff } } });
    },
    deleteExpired(cutoff, limit) {
      // The outer WHERE repeats the rule on purpose: Postgres checks it again once it holds the row,
      // so a lead linked or a message sent since the inner select keeps the conversation.
      return client.$executeRaw`
        DELETE FROM ${table("chat_sessions")}
        WHERE "id" IN (
          SELECT "id" FROM ${table("chat_sessions")}
          WHERE "inquiryId" IS NULL AND "updatedAt" < ${cutoff}::timestamp(3)
          ORDER BY "updatedAt" ASC
          LIMIT ${limit}
        )
        AND "inquiryId" IS NULL AND "updatedAt" < ${cutoff}::timestamp(3)`;
    },
  };
}

export function chatTrainingRepo(client: DbClient): ChatTrainingRepo {
  return {
    list({ active, category, limit, offset }) {
      return client.chatTrainingEntry.findMany({
        where: { ...(active !== undefined ? { isActive: active } : {}), ...(category ? { category } : {}) },
        orderBy: [{ priority: "desc" }, { createdAt: "desc" }],
        take: limit,
        skip: offset,
      });
    },
    find(id) {
      return client.chatTrainingEntry.findUnique({ where: { id } });
    },
    findMany(ids) {
      return client.chatTrainingEntry.findMany({ where: { id: { in: [...ids] } } });
    },
    create(input) {
      return client.chatTrainingEntry.create({ data: input });
    },
    update(id, input) {
      return client.chatTrainingEntry.update({ where: { id }, data: input });
    },
    async delete(id) {
      await client.chatTrainingEntry.delete({ where: { id } });
    },
  };
}
