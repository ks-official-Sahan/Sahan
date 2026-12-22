import type { Prisma } from "@prisma/client";

import type { AiConfigInsert, AiConfigRepo, AiConfigRow, AiConfigSummary } from "../ai-config";
import type { DbClient } from "./client";
import { translateUnique } from "./errors";

const select = { version: true, config: true, summary: true, reason: true, authorId: true, authorEmail: true, authorRole: true, createdAt: true } as const;
const summarySelect = { version: true, summary: true, reason: true, authorId: true, authorEmail: true, authorRole: true, createdAt: true } as const;

export function aiConfigRepo(client: DbClient): AiConfigRepo {
  return {
    latest(): Promise<AiConfigRow | null> {
      return client.aiConfigVersion.findFirst({ orderBy: { version: "desc" }, select });
    },
    version(version: number): Promise<AiConfigRow | null> {
      return client.aiConfigVersion.findUnique({ where: { version }, select });
    },
    history(limit: number): Promise<AiConfigSummary[]> {
      return client.aiConfigVersion.findMany({ orderBy: { version: "desc" }, take: limit, select: summarySelect });
    },
    insert(row: AiConfigInsert) {
      return translateUnique(async () => {
        await client.aiConfigVersion.create({ data: { ...row, config: row.config as Prisma.InputJsonValue } });
      });
    },
    async pruneOld(keep) {
      // Versions are consecutive, so "older than the newest `keep`" is one range delete.
      const newest = await client.aiConfigVersion.findFirst({ orderBy: { version: "desc" }, select: { version: true } });
      if (!newest || newest.version <= keep) return 0;
      const { count } = await client.aiConfigVersion.deleteMany({ where: { version: { lte: newest.version - keep } } });
      return count;
    },
  };
}
