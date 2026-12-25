import { Prisma } from "@prisma/client";
import { queryTerms } from "@sahan-sac/chat-kit/knowledge";

import { KNOWLEDGE_KINDS, type KnowledgeMatch, type KnowledgePartRow, type KnowledgeRepo, type PartToEmbed, type TrainingSourceDecision } from "../knowledge";
import type { DbClient } from "./client";
import { table } from "./raw";

const SELECT = { id: true, kind: true, refId: true, part: true, title: true, text: true, url: true, core: true, blockedReason: true, updatedAt: true } as const;
const ORDER: Prisma.KnowledgePartOrderByWithRelationInput[] = [{ kind: "asc" }, { title: "asc" }, { refId: "asc" }, { part: "asc" }];
/** Originals per statement. At 12 parameters a part, Postgres' limit of 65,535 is far away. */
const BATCH = 100;

const rowsOf = (rows: unknown) => rows as KnowledgePartRow[];

export function knowledgeRepo(client: DbClient): KnowledgeRepo {
  return {
    async core() {
      return rowsOf(await client.knowledgePart.findMany({ where: { core: true, blockedReason: null }, select: SELECT, orderBy: ORDER }));
    },
    async search(text, limit) {
      // Letters and digits only, so no term can be read as search syntax. Any word may match; the rank sorts.
      const terms = queryTerms(text).slice(0, 40);
      if (terms.length === 0) return [];
      // The vector expression must stay exactly the index's own, or the index is not used.
      const vector = Prisma.sql`to_tsvector('english'::regconfig, "title" || ' ' || "text")`;
      const query = Prisma.sql`websearch_to_tsquery('english'::regconfig, ${terms.join(" or ")})`;
      return client.$queryRaw<KnowledgeMatch[]>`
        SELECT "id", "kind", "refId", "part", "title", "text", "url", "core", "blockedReason", "updatedAt", ts_rank(${vector}, ${query})::float8 AS "rank",
          CASE WHEN "embeddedHash" = "hash" THEN "embeddingModel" END AS "vectorModel"
        FROM ${table("knowledge_parts")}
        WHERE ${vector} @@ ${query} AND "blockedReason" IS NULL
        ORDER BY "rank" DESC, "id"
        LIMIT ${limit}`;
    },
    async all(limit) {
      return client.$queryRaw<KnowledgePartRow[]>`
        SELECT "id", "kind", "refId", "part", "title", "text", "url", "core", "blockedReason", "updatedAt"
        FROM ${table("knowledge_parts")}
        WHERE "blockedReason" IS NULL
        ORDER BY "core" DESC, array_position(${[...KNOWLEDGE_KINDS]}::text[], "kind"), "refId", "part"
        LIMIT ${limit}`;
    },
    async list({ kind, query, blocked, limit, offset }) {
      const where: Prisma.KnowledgePartWhereInput = {
        ...(kind ? { kind } : {}),
        ...(blocked === undefined ? {} : { blockedReason: blocked ? { not: null } : null }),
        ...(query ? { OR: [{ title: { contains: query, mode: "insensitive" } }, { text: { contains: query, mode: "insensitive" } }] } : {}),
      };
      const [rows, total] = await Promise.all([
        client.knowledgePart.findMany({ where, select: SELECT, orderBy: ORDER, take: limit, skip: offset }),
        client.knowledgePart.count({ where }),
      ]);
      return { rows: rowsOf(rows), total };
    },
    async lock(kind) {
      await client.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`knowledge:${kind}`}))`;
    },
    states(kind, refIds) {
      return client.knowledgePart.findMany({
        where: { kind, ...(refIds ? { refId: { in: [...refIds] } } : {}) },
        select: { refId: true, part: true, url: true, core: true, blockedReason: true, hash: true },
      });
    },
    async replace(kind, originals) {
      const at = new Date();
      for (let start = 0; start < originals.length; start += BATCH) {
        const batch = originals.slice(start, start + BATCH);
        // Parts past the new end go; the others are overwritten in place, which keeps their vectors.
        await client.knowledgePart.deleteMany({ where: { kind, OR: batch.map(({ refId, parts }) => ({ refId, part: { gte: parts.length } })) } });
        const rows = batch.flatMap(({ refId, parts }) =>
          parts.map((part) => Prisma.sql`(gen_random_uuid()::text, ${kind}::text, ${refId}::text, ${part.part}::integer, ${part.title}::text, ${part.text}::text, ${part.url}::text, ${part.core}::boolean, ${part.hash}::text, ${part.blockedReason}::text, ${at}::timestamp, ${at}::timestamp)`),
        );
        if (rows.length === 0) continue;
        await client.$executeRaw`
          INSERT INTO ${table("knowledge_parts")} AS k ("id", "kind", "refId", "part", "title", "text", "url", "core", "hash", "blockedReason", "createdAt", "updatedAt")
          VALUES ${Prisma.join(rows)}
          ON CONFLICT ("kind", "refId", "part") DO UPDATE SET
            "title" = EXCLUDED."title", "text" = EXCLUDED."text", "url" = EXCLUDED."url", "core" = EXCLUDED."core",
            "hash" = EXCLUDED."hash", "blockedReason" = EXCLUDED."blockedReason", "updatedAt" = EXCLUDED."updatedAt",
            "embedding" = CASE WHEN EXCLUDED."blockedReason" IS NULL THEN k."embedding" ELSE '{}'::real[] END,
            "embeddedHash" = CASE WHEN EXCLUDED."blockedReason" IS NULL THEN k."embeddedHash" END`;
      }
    },
    async remove(kind, refIds) {
      if (refIds.length > 0) await client.knowledgePart.deleteMany({ where: { kind, refId: { in: [...refIds] } } });
    },
    async decisions(kind, refIds) {
      const rows = await client.trainingSource.findMany({
        where: { ...(kind ? { kind } : {}), ...(refIds ? { refId: { in: [...refIds] } } : {}) },
        select: { kind: true, refId: true, included: true },
      });
      return rows as TrainingSourceDecision[];
    },
    async setIncluded({ kind, refIds, included, userId }) {
      // Two statements for any number of ids; the kind's lock keeps another change out between them.
      await client.trainingSource.updateMany({ where: { kind, refId: { in: [...refIds] } }, data: { included, createdById: userId } });
      await client.trainingSource.createMany({ data: refIds.map((refId) => ({ kind, refId, included, createdById: userId })), skipDuplicates: true });
    },
    async leadsUsed() {
      const rows = await client.$queryRaw<{ id: string }[]>`
        SELECT DISTINCT d."inquiryId" AS "id" FROM ${table("draft_answers")} d
        JOIN ${table("knowledge_parts")} k ON k."kind" = 'training' AND k."refId" = d."trainingEntryId" AND k."blockedReason" IS NULL
        WHERE d."inquiryId" IS NOT NULL AND d."state" = 'approved'`;
      return rows.map((row) => row.id);
    },
    toEmbed(model, limit) {
      return client.$queryRaw<PartToEmbed[]>`
        SELECT "id", "title", "text", "hash" FROM ${table("knowledge_parts")}
        WHERE "blockedReason" IS NULL AND ("embeddedHash" IS DISTINCT FROM "hash" OR "embeddingModel" IS DISTINCT FROM ${model})
        ORDER BY "updatedAt", "id"
        LIMIT ${limit}`;
    },
    async embeddedCount(model) {
      const [row] = await client.$queryRaw<{ total: number; ready: number }[]>`
        SELECT count(*)::int AS "total", (count(*) FILTER (WHERE "embeddedHash" = "hash" AND "embeddingModel" = ${model}))::int AS "ready"
        FROM ${table("knowledge_parts")} WHERE "blockedReason" IS NULL`;
      return row;
    },
    nearest(model, vector, limit) {
      // The question's vector is parsed once, not once per part.
      // shortcut: every vector is read for each question, fine for some thousand parts; more needs a vector index.
      return client.$queryRaw<KnowledgeMatch[]>`
        WITH asked AS MATERIALIZED (SELECT ${`{${vector.join(",")}}`}::text::real[] AS "vector")
        SELECT "id", "kind", "refId", "part", "title", "text", "url", "core", "blockedReason", "updatedAt", closeness."rank"
        FROM ${table("knowledge_parts")}
        CROSS JOIN asked
        CROSS JOIN LATERAL (SELECT sum(pair.a::float8 * pair.b::float8) AS "rank" FROM unnest("embedding", asked."vector") AS pair(a, b)) AS closeness
        WHERE "blockedReason" IS NULL AND "embeddedHash" = "hash" AND "embeddingModel" = ${model}
          AND cardinality("embedding") = cardinality(asked."vector")
        ORDER BY closeness."rank" DESC, "id"
        LIMIT ${limit}`;
    },
    async saveEmbeddings(model, rows) {
      const saved = await Promise.all(
        rows.map(({ id, hash, embedding }) =>
          client.knowledgePart.updateMany({ where: { id, hash, blockedReason: null }, data: { embedding: [...embedding], embeddingModel: model, embeddedHash: hash } }),
        ),
      );
      return saved.reduce((sum, { count }) => sum + count, 0);
    },
  };
}
