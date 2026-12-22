import type { DraftAnswerGroup, DraftAnswerRepo } from "../draft-answers";
import type { DbClient } from "./client";
import { table } from "./raw";

export function draftAnswerRepo(client: DbClient): DraftAnswerRepo {
  return {
    listWaiting({ limit, offset }) {
      return client.draftAnswer.findMany({
        where: { state: "waiting" },
        orderBy: [{ askCount: "desc" }, { createdAt: "desc" }, { id: "asc" }],
        take: limit,
        skip: offset,
      });
    },
    find(id) {
      return client.draftAnswer.findUnique({ where: { id } });
    },
    forLead(inquiryId) {
      return client.draftAnswer.findMany({
        where: { inquiryId },
        orderBy: { createdAt: "desc" },
        select: { id: true, state: true, createdAt: true },
      });
    },
    findByGroupKeys(groupKeys) {
      return client.draftAnswer.findMany({ where: { groupKey: { in: groupKeys } } });
    },
    async listGroups(limit) {
      const rows = await client.draftAnswer.findMany({
        where: { groupKey: { not: null } },
        orderBy: { createdAt: "desc" },
        take: limit,
        select: { id: true, groupKey: true, state: true, askCount: true, dismissedCount: true },
      });
      return rows.flatMap(({ groupKey, ...row }) => (groupKey ? [{ ...row, groupKey }] : []));
    },
    async addAsks(groupKey, people) {
      // Raw, so updatedAt keeps its value: edit and approve compare it with the open form's.
      const [row] = await client.$queryRaw<DraftAnswerGroup[]>`
        UPDATE ${table("draft_answers")} SET "askCount" = "askCount" + ${people}
        WHERE "groupKey" = ${groupKey}
        RETURNING "id", "groupKey", "state", "askCount", "dismissedCount"`;
      return row ?? null;
    },
    async create(input) {
      // skipDuplicates, not a caught unique error: that would abort the caller's transaction.
      const [row] = await client.draftAnswer.createManyAndReturn({ data: [input], skipDuplicates: true });
      return row ?? null;
    },
    async edit(id, { question, answer }, updatedAt) {
      const { count } = await client.draftAnswer.updateMany({ where: { id, state: "waiting", updatedAt }, data: { question, answer } });
      return count > 0;
    },
    async approve(id, { question, answer }, updatedAt, decidedById) {
      const [row] = await client.draftAnswer.updateManyAndReturn({
        where: { id, state: "waiting", updatedAt },
        data: { question, answer, state: "approved", decidedById, decidedAt: new Date() },
      });
      return row ?? null;
    },
    async linkTrainingEntry(id, trainingEntryId) {
      await client.draftAnswer.update({ where: { id }, data: { trainingEntryId } });
    },
    async dismiss(id, decidedById) {
      const [row] = await client.draftAnswer.updateManyAndReturn({
        where: { id, state: "waiting" },
        data: { state: "dismissed", decidedById, decidedAt: new Date() },
      });
      // The first update holds the row lock, so this count cannot be stale.
      return row ? client.draftAnswer.update({ where: { id }, data: { dismissedCount: row.askCount } }) : null;
    },
    async reopen(id, { question, answer, askCount }) {
      const { count } = await client.draftAnswer.updateMany({
        where: { id, state: "dismissed" },
        data: { question, answer, askCount, state: "waiting", decidedById: null, decidedAt: null },
      });
      return count > 0;
    },
  };
}
