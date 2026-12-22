import type { Prisma } from "@prisma/client";

import type { AiCredentialRepo, AiCredentialRow } from "../ai-credentials";
import type { DbClient } from "./client";

const select = { providerId: true, sealed: true, hints: true, updatedById: true, updatedAt: true } as const;

export function aiCredentialRepo(client: DbClient): AiCredentialRepo {
  return {
    list(): Promise<AiCredentialRow[]> {
      return client.aiCredential.findMany({ select, orderBy: { providerId: "asc" } }) as Promise<AiCredentialRow[]>;
    },
    get(providerId) {
      return client.aiCredential.findUnique({ where: { providerId }, select }) as Promise<AiCredentialRow | null>;
    },
    async put(row) {
      const data = { sealed: row.sealed, hints: row.hints as Prisma.InputJsonValue, updatedById: row.updatedById };
      await client.aiCredential.upsert({ where: { providerId: row.providerId }, create: { providerId: row.providerId, ...data }, update: data });
    },
    async remove(providerId) {
      const { count } = await client.aiCredential.deleteMany({ where: { providerId } });
      return count > 0;
    },
    async replaceSealed(providerId, expected, sealed) {
      const { count } = await client.aiCredential.updateMany({ where: { providerId, sealed: expected }, data: { sealed } });
      return count > 0;
    },
  };
}
