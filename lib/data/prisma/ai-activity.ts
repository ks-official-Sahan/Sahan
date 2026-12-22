import { Prisma } from "@prisma/client";

import type { AiActivityRepo, AiRequestRowInput, AiRequestView, AiUsageDayRow, AiUsageTotalInput } from "../ai-activity";
import type { DbClient } from "./client";
import { table } from "./raw";

const dailyKey = (t: AiUsageTotalInput) => JSON.stringify([t.day, t.providerId, t.model, t.purpose]);

const VIEW = {
  id: true, requestId: true, purpose: true, providerId: true, model: true, effort: true, result: true, errorClass: true,
  ms: true, inputTokens: true, outputTokens: true, estimated: true, costMicros: true, createdAt: true,
} as const;

export function aiActivityRepo(client: DbClient): AiActivityRepo {
  return {
    async record(requests, totals) {
      if (requests.length > 0) {
        await client.aiRequest.createMany({
          data: requests.map((row: AiRequestRowInput) => ({ ...row, costMicros: row.costMicros === null ? null : BigInt(row.costMicros) })),
        });
      }
      // One multi-row upsert: the database adds the increments, so overlapping requests never lose a count.
      // Rows are sorted by key so two overlapping requests lock the same rows in the same order (no deadlock).
      // Callers give one total per key (planRun does), since Postgres rejects a second change to one row in a statement.
      if (totals.length === 0) return;
      const rows = [...totals]
        .sort((a, b) => dailyKey(a).localeCompare(dailyKey(b)))
        .map((t) => Prisma.sql`(${t.day}::date, ${t.providerId}::text, ${t.model}::text, ${t.purpose}::text, ${t.requests}::integer, ${t.failures}::integer, ${t.inputTokens}::bigint, ${t.outputTokens}::bigint, ${t.costMicros}::bigint, ${t.unpriced}::integer, ${t.ms}::bigint)`);
      await client.$executeRaw`
        INSERT INTO ${table("ai_usage_daily")} AS daily ("day", "providerId", "model", "purpose", "requests", "failures", "inputTokens", "outputTokens", "costMicros", "unpriced", "ms")
        VALUES ${Prisma.join(rows)}
        ON CONFLICT ("day", "providerId", "model", "purpose") DO UPDATE SET
          "requests" = daily."requests" + EXCLUDED."requests",
          "failures" = daily."failures" + EXCLUDED."failures",
          "inputTokens" = daily."inputTokens" + EXCLUDED."inputTokens",
          "outputTokens" = daily."outputTokens" + EXCLUDED."outputTokens",
          "costMicros" = daily."costMicros" + EXCLUDED."costMicros",
          "unpriced" = daily."unpriced" + EXCLUDED."unpriced",
          "ms" = daily."ms" + EXCLUDED."ms"`;
    },

    async list({ providerId, model, purpose, result, before }, take) {
      const rows = await client.aiRequest.findMany({
        where: {
          ...(providerId ? { providerId } : {}),
          ...(model ? { model } : {}),
          ...(purpose ? { purpose } : {}),
          ...(result ? { result } : {}),
          ...(before ? { OR: [{ createdAt: { lt: before.createdAt } }, { createdAt: before.createdAt, id: { lt: before.id } }] } : {}),
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take,
        select: VIEW,
      });
      // BigInt never leaves the repository: money is a plain number of millionths of a dollar.
      return rows.map((row) => ({ ...row, costMicros: row.costMicros === null ? null : Number(row.costMicros) }) as AiRequestView);
    },

    async usageBetween(fromDay, toDay) {
      // The primary key starts with the day, so this is one range scan over the month's rows.
      const rows = await client.$queryRaw<Array<{ day: string; providerId: string; model: string; purpose: string; requests: bigint; failures: bigint; inputTokens: bigint; outputTokens: bigint; costMicros: bigint; unpriced: bigint; ms: bigint }>>`
        SELECT to_char("day", 'YYYY-MM-DD') AS day, "providerId", "model", "purpose", SUM("requests")::bigint AS requests, SUM("failures")::bigint AS failures, SUM("inputTokens")::bigint AS "inputTokens", SUM("outputTokens")::bigint AS "outputTokens", SUM("costMicros")::bigint AS "costMicros", SUM("unpriced")::bigint AS unpriced, SUM("ms")::bigint AS ms
        FROM ${table("ai_usage_daily")}
        WHERE "day" >= ${fromDay}::date AND "day" <= ${toDay}::date
        GROUP BY "day", "providerId", "model", "purpose"`;
      return rows.map((row): AiUsageDayRow => ({
        day: row.day, providerId: row.providerId, model: row.model, purpose: row.purpose, requests: Number(row.requests), failures: Number(row.failures), inputTokens: Number(row.inputTokens), outputTokens: Number(row.outputTokens), costMicros: Number(row.costMicros), unpriced: Number(row.unpriced), ms: Number(row.ms),
      }));
    },

    async pruneRequestsBefore(before, batch) {
      const oldest = await client.aiRequest.findMany({
        where: { createdAt: { lt: before } },
        orderBy: { createdAt: "asc" },
        take: batch,
        select: { id: true },
      });
      if (oldest.length === 0) return 0;
      const { count } = await client.aiRequest.deleteMany({ where: { id: { in: oldest.map((row) => row.id) } } });
      return count;
    },

    async pruneUsageBefore(day) {
      const { count } = await client.aiUsageDaily.deleteMany({ where: { day: { lt: day } } });
      return count;
    },
  };
}
