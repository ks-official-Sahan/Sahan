import type { ChatTestQuestionRepo } from "../chat-test-questions";
import type { DbClient } from "./client";

const select = { id: true, question: true, lastResult: true, lastRunAt: true } as const;

export function chatTestQuestionRepo(client: DbClient): ChatTestQuestionRepo {
  return {
    list: () => client.chatTestQuestion.findMany({ select, orderBy: [{ position: "asc" }, { createdAt: "asc" }] }),
    count: () => client.chatTestQuestion.count(),
    find: (id) => client.chatTestQuestion.findUnique({ where: { id }, select }),
    create: (input) => client.chatTestQuestion.create({ data: input, select }),
    async saveResult(id, result) {
      const { count } = await client.chatTestQuestion.updateMany({ where: { id }, data: { lastResult: result, lastRunAt: new Date() } });
      return count > 0;
    },
    async delete(id) {
      const { count } = await client.chatTestQuestion.deleteMany({ where: { id } });
      return count > 0;
    },
  };
}
