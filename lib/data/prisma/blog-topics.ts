import { Prisma, type BlogTopic } from "@prisma/client";
import { z } from "zod";

import { WRITING_LENGTHS, WRITING_TONES } from "@sahan-sac/blog-kit/outline";
import { POST_SOURCE_KINDS } from "@sahan-sac/blog-kit/sources";

import { TOPIC_STATES, type BlogTopicRepo, type BlogTopicRow, type TopicInput } from "../blog-topics";
import type { DbClient } from "./client";
import { table } from "./raw";

const WITH_PROGRESS = { writingSession: { select: { id: true, sections: { select: { state: true } } } } } satisfies Prisma.BlogTopicInclude;
const ORDER = [{ position: "asc" }, { createdAt: "asc" }, { id: "asc" }] satisfies Prisma.BlogTopicOrderByWithRelationInput[];

const sourcesSchema = z.array(z.object({ kind: z.enum(POST_SOURCE_KINDS), id: z.string() })).catch([]);
const toneSchema = z.enum(WRITING_TONES).catch("Professional");
const lengthSchema = z.enum(WRITING_LENGTHS).catch("Medium");
const stateSchema = z.enum(TOPIC_STATES).catch("failed");

type WithProgress = BlogTopic & { writingSession: { id: string; sections: { state: string }[] } | null };

function toRow({ writingSession, ...row }: WithProgress): BlogTopicRow {
  const sections = writingSession?.sections ?? [];
  return {
    id: row.id,
    title: row.title,
    notes: row.notes,
    sources: sourcesSchema.parse(row.sources),
    length: lengthSchema.parse(row.length),
    tone: toneSchema.parse(row.tone),
    position: row.position,
    state: stateSchema.parse(row.state),
    error: row.error,
    postId: row.postId,
    startedAt: row.startedAt,
    createdById: row.createdById,
    sessionId: writingSession?.id ?? null,
    sectionsDone: sections.filter((section) => section.state === "done").length,
    sectionsTotal: sections.length,
  };
}

const inputData = ({ title, notes, sources, length, tone }: TopicInput) => ({
  title,
  notes,
  length,
  tone,
  sources: sources.map(({ kind, id }) => ({ kind, id })),
});

export function blogTopicRepo(client: DbClient): BlogTopicRepo {
  return {
    async list() {
      const rows = (await client.blogTopic.findMany({ orderBy: ORDER, include: WITH_PROGRESS })).map(toRow);
      const postIds = rows.flatMap((row) => (row.postId ? [row.postId] : []));
      if (postIds.length === 0) return rows;
      // Not a foreign key, so a deleted draft leaves its id behind.
      const present = new Set((await client.post.findMany({ where: { id: { in: postIds } }, select: { id: true } })).map((post) => post.id));
      return rows.map((row) => (row.postId && !present.has(row.postId) ? { ...row, postId: null } : row));
    },
    async find(id) {
      const row = await client.blogTopic.findUnique({ where: { id }, include: WITH_PROGRESS });
      return row && toRow(row);
    },
    count: () => client.blogTopic.count(),
    async firstWaiting() {
      const row = await client.blogTopic.findFirst({ where: { state: "waiting" }, orderBy: ORDER, include: WITH_PROGRESS });
      return row && toRow(row);
    },
    async create({ createdById, ...input }) {
      const last = await client.blogTopic.aggregate({ _max: { position: true } });
      const row = await client.blogTopic.create({
        data: { ...inputData(input), createdById, position: (last._max.position ?? -1) + 1 },
        include: WITH_PROGRESS,
      });
      return toRow(row);
    },
    async update(id, input) {
      const { count } = await client.blogTopic.updateMany({ where: { id, state: { in: ["waiting", "failed"] } }, data: inputData(input) });
      return count === 1;
    },
    async move(id, beforeId) {
      if (id === beforeId) return false;
      // Locked, so two moves at once are applied one after the other.
      await client.$queryRaw`SELECT "id" FROM ${table("blog_topics")} ORDER BY "id" FOR UPDATE`;
      const ids = (await client.blogTopic.findMany({ orderBy: ORDER, select: { id: true } })).map((row) => row.id);
      if (!ids.includes(id) || (beforeId !== null && !ids.includes(beforeId))) return false;
      const next = ids.filter((each) => each !== id);
      next.splice(beforeId === null ? next.length : next.indexOf(beforeId), 0, id);
      await client.$executeRaw`
        UPDATE ${table("blog_topics")} AS t SET "position" = o."position"
        FROM (VALUES ${Prisma.join(next.map((each, index) => Prisma.sql`(${each}::text, ${index}::integer)`))}) AS o("id", "position")
        WHERE t."id" = o."id" AND t."position" <> o."position"`;
      return true;
    },
    async delete(id) {
      // The key cascades, but a session whose text became a draft belongs to that draft.
      await client.blogWritingSession.updateMany({ where: { topicId: id, postId: { not: null } }, data: { topicId: null } });
      const { count } = await client.blogTopic.deleteMany({ where: { id } });
      return count === 1;
    },
    async lastScheduled() {
      const last = await client.blogTopicStart.findFirst({ orderBy: { day: "desc" } });
      const row = last && (await client.blogTopic.findUnique({ where: { id: last.topicId }, include: WITH_PROGRESS }));
      return row ? toRow(row) : null;
    },
    async claimDay(day, topicId) {
      // skipDuplicates, not a caught violation: Postgres would abort the transaction.
      const { count } = await client.blogTopicStart.createMany({ data: [{ day, topicId }], skipDuplicates: true });
      return count === 1;
    },
    async start(id, from, now) {
      const { count } = await client.blogTopic.updateMany({
        where: { id, state: { in: [...from] } },
        data: { state: "writing", error: null, startedAt: now },
      });
      return count === 1;
    },
    async finish(id, postId) {
      const { count } = await client.blogTopic.updateMany({ where: { id, state: "writing", postId: null }, data: { state: "ready", error: null, postId } });
      return count === 1;
    },
    async fail(id, error) {
      const { count } = await client.blogTopic.updateMany({ where: { id, state: "writing" }, data: { state: "failed", error } });
      return count === 1;
    },
  };
}
