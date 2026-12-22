import type { Prisma } from "@prisma/client";

import type { AiProviderModelsRow, AiProviderStateRepo } from "../ai-provider-state";
import type { DbClient } from "./client";

export function aiProviderStateRepo(client: DbClient): AiProviderStateRepo {
  return {
    async models(providerId): Promise<AiProviderModelsRow | null> {
      const row = await client.aiProviderState.findUnique({ where: { providerId }, select: { models: true, modelsAt: true } });
      if (!row) return null;
      const models = Array.isArray(row.models) && row.models.every((id) => typeof id === "string") ? (row.models as string[]) : null;
      return { models, modelsAt: row.modelsAt };
    },
    async saveModels(providerId, models, at) {
      const data = { models: models as Prisma.InputJsonValue, modelsAt: at };
      await client.aiProviderState.upsert({ where: { providerId }, create: { providerId, ...data }, update: data });
    },
  };
}
