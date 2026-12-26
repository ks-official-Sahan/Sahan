import type { DbClient } from "./client";
import { table } from "./raw";
import type { AiStrictRepo, StrictReserveWindow } from "../ai-strict";

// Each window is one INSERT ... SELECT ... ON CONFLICT DO UPDATE whose WHERE keeps the counter within
// its limit and returns the row. No row back means that window refused. The windows are taken in the
// fixed order the caller gives, in one transaction, so a refused window rolls back the others.
// Settling and pruning never read first, so there is no read-then-write race.

class Refused extends Error {}

const MARGIN_MS = { minute: 24 * 3600_000, day: 2 * 86_400_000, month: 62 * 86_400_000 } as const;

export function aiStrictRepo(client: DbClient): AiStrictRepo {
  const prisma = client as unknown as { $transaction: <T>(fn: (tx: DbClient) => Promise<T>) => Promise<T> };
  return {
    async reserve(providerId, windows, amount, now) {
      const reqAmount = BigInt(amount.requests);
      try {
        await prisma.$transaction(async (tx) => {
          for (const window of windows) {
            const reqLimit = window.requestLimit === null ? null : BigInt(window.requestLimit);
            const tokLimit = window.tokenLimit === null ? null : BigInt(window.tokenLimit);
            const offset = BigInt(window.offset);
            const counterId = window.other?.counterId ?? providerId;
            const tokAmount = BigInt(window.other?.amount ?? amount.tokens);
            const rows = await (tx as DbClient).$queryRaw<Array<{ requests: bigint }>>`
              INSERT INTO ${table("ai_strict_counters")} AS counter ("providerId", "kind", "windowStart", "requests", "tokens", "updatedAt")
              SELECT ${counterId}, ${window.kind}, ${window.start}::timestamp(3), ${reqAmount}::bigint, ${tokAmount}::bigint, ${now}::timestamp(3)
              WHERE (${reqLimit}::bigint IS NULL OR ${reqAmount}::bigint <= ${reqLimit}::bigint)
                AND (${tokLimit}::bigint IS NULL OR ${tokAmount}::bigint + ${offset}::bigint <= ${tokLimit}::bigint)
              ON CONFLICT ("providerId", "kind", "windowStart") DO UPDATE SET
                "requests" = counter."requests" + EXCLUDED."requests",
                "tokens" = counter."tokens" + EXCLUDED."tokens",
                "updatedAt" = EXCLUDED."updatedAt"
              WHERE (${reqLimit}::bigint IS NULL OR counter."requests" + EXCLUDED."requests" <= ${reqLimit}::bigint)
                AND (${tokLimit}::bigint IS NULL OR counter."tokens" + EXCLUDED."tokens" + ${offset}::bigint <= ${tokLimit}::bigint)
              RETURNING "requests"`;
            if (rows.length === 0) throw new Refused();
          }
        });
        return true;
      } catch (error) {
        if (error instanceof Refused) return false;
        throw error;
      }
    },

    async settle(providerId, windows, deltaTokens, now) {
      if (deltaTokens === 0 || windows.length === 0) return;
      const delta = BigInt(Math.trunc(deltaTokens));
      await prisma.$transaction(async (tx) => {
        for (const window of windows) {
          await (tx as DbClient).$executeRaw`
            UPDATE ${table("ai_strict_counters")}
            SET "tokens" = GREATEST(0, "tokens" + ${delta}::bigint), "updatedAt" = ${now}::timestamp(3)
            WHERE "providerId" = ${providerId} AND "kind" = ${window.kind} AND "windowStart" = ${window.start}::timestamp(3)`;
        }
      });
    },

    async counters(providerId, windows) {
      if (windows.length === 0) return [];
      const rows = await (client as unknown as { aiStrictCounter: { findMany: (args: unknown) => Promise<Array<{ kind: string; windowStart: Date; requests: bigint; tokens: bigint }>> } })
        .aiStrictCounter.findMany({
          where: { providerId, OR: windows.map((w) => ({ kind: w.kind, windowStart: w.start })) },
          select: { kind: true, windowStart: true, requests: true, tokens: true },
        });
      return rows.map((row) => ({ kind: row.kind, start: row.windowStart, requests: Number(row.requests), tokens: Number(row.tokens) }));
    },

    async pruneFinished(now) {
      let count = 0;
      for (const kind of ["minute", "day", "month"] as const) {
        const before = new Date(now.getTime() - MARGIN_MS[kind]);
        count += await (client as unknown as { $executeRaw: (s: TemplateStringsArray, ...v: unknown[]) => Promise<number> })
          .$executeRaw`DELETE FROM ${table("ai_strict_counters")} WHERE "kind" = ${kind} AND "windowStart" < ${before}::timestamp(3)`;
      }
      return count;
    },
  };
}

export type { StrictReserveWindow };
