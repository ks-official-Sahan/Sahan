import type { Prisma } from "@prisma/client";

import type { AiProviderModelsRow, AiProviderStateRepo } from "../ai-provider-state";
import type { DbClient } from "./client";

/** Stored models are checked on read: anything else is no list, never a crash. */
function parseStored(value: unknown): Array<{ id: string; label: string }> | null {
  if (!Array.isArray(value)) return null;
  const models: Array<{ id: string; label: string }> = [];
  for (const entry of value) {
    if (typeof entry !== "object" || entry === null) return null;
    const { id, label } = entry as { id?: unknown; label?: unknown };
    if (typeof id !== "string" || typeof label !== "string") return null;
    models.push({ id, label });
  }
  return models;
}

export function aiProviderStateRepo(client: DbClient): AiProviderStateRepo {
  return {
    async models(providerId): Promise<AiProviderModelsRow | null> {
      const row = await client.aiProviderState.findUnique({ where: { providerId }, select: { models: true, modelsAt: true } });
      if (!row) return null;
      const models = parseStored(row.models);
      return { models, modelsAt: row.modelsAt };
    },
    async modelsFor(providerIds) {
      if (providerIds.length === 0) return new Map();
      const rows = await client.aiProviderState.findMany({ where: { providerId: { in: [...providerIds] } }, select: { providerId: true, models: true, modelsAt: true } });
      return new Map(rows.map((row) => [row.providerId, { models: parseStored(row.models), modelsAt: row.modelsAt }]));
    },
    async saveModels(providerId, models, at) {
      const data = { models: models as Prisma.InputJsonValue, modelsAt: at };
      await client.aiProviderState.upsert({ where: { providerId }, create: { providerId, ...data }, update: data });
    },
  };
}
