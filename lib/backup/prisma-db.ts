import "server-only";

import { Prisma, type PrismaClient } from "@prisma/client";

import { reposFor } from "@/lib/data";
import type { Repos } from "@/lib/data/repos";
import { db } from "@/lib/db/prisma";

import type { BackupDb, Query } from "./sql";

// BackupDb over the app's Prisma client (Neon WebSocket driver): an
// interactive transaction holds one connection, which the server-side
// cursors in export.ts need. Statements that return no rows go through
// $executeRawUnsafe, the rest through $queryRawUnsafe.

const RETURNS_ROWS = /^\s*(SELECT|SHOW|FETCH|WITH|VALUES)\b/i;

/**
 * Steps run in the same transaction as a restore: `before` ahead of it,
 * `after` once it has finished (with its result), so an audit row or a kept
 * value commits or rolls back with the restored data.
 */
export interface TransactionHooks {
  before?: (query: Query) => Promise<void>;
  after?: (query: Query, tx: Repos, result: unknown) => Promise<void>;
}

export const prismaBackupDb: BackupDb = withHooks({});

/** Over `client`: by default the database the site uses now. */
export function withHooks(hooks: TransactionHooks, client: Pick<PrismaClient, "$transaction"> = db): BackupDb {
  return {
  transaction(fn, { snapshot, timeoutMs }) {
    return client.$transaction(
      async (tx) => {
        if (snapshot) await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
        const query: Query = async <Row,>(text: string, params: unknown[] = []) => {
          if (RETURNS_ROWS.test(text)) return tx.$queryRawUnsafe<Row[]>(text, ...params);
          await tx.$executeRawUnsafe(text, ...params);
          return [] as Row[];
        };
        await hooks.before?.(query);
        const result = await fn(query);
        await hooks.after?.(query, reposFor(tx), result);
        return result;
      },
      {
        isolationLevel: snapshot ? Prisma.TransactionIsolationLevel.RepeatableRead : Prisma.TransactionIsolationLevel.ReadCommitted,
        timeout: timeoutMs,
        // A suspended Neon compute takes a few seconds to wake.
        maxWait: 20_000,
      }
    );
  },
};
}
