import { usageDay, type ApiClientRepo, type ApiUsageDay } from "../api-clients";
import type { DbClient } from "./client";

const VIEW = { id: true, name: true, keyId: true, lastUsedAt: true, createdAt: true, previousSecretUntil: true, config: true } as const;

export function apiClientRepo(client: DbClient): ApiClientRepo {
  return {
    list() {
      return client.apiClient.findMany({ orderBy: { createdAt: "asc" }, select: VIEW });
    },
    count() {
      return client.apiClient.count();
    },
    findByKeyId(keyId) {
      return client.apiClient.findUnique({ where: { keyId }, select: { id: true, secretCipher: true, previousSecretCipher: true, previousSecretUntil: true, lastUsedAt: true, config: true },
      });
    },
    create(input) {
      return client.apiClient.create({ data: input, select: VIEW });
    },
    async setConfig(id, config) {
      const { count } = await client.apiClient.updateMany({ where: { id }, data: { config } });
      return count === 1 ? client.apiClient.findUnique({ where: { id }, select: VIEW }) : null;
    },
    async rotate(id, secretCipher, keepPreviousUntil) {
      const current = await client.apiClient.findUnique({ where: { id }, select: { secretCipher: true } });
      if (!current) return null;
      // Guarded on the secret that was read: two rotations at once cannot both keep the same "previous".
      const { count } = await client.apiClient.updateMany({
        where: { id, secretCipher: current.secretCipher },
        data: { secretCipher, previousSecretCipher: keepPreviousUntil ? current.secretCipher : null, previousSecretUntil: keepPreviousUntil },
      });
      return count === 1 ? client.apiClient.findUnique({ where: { id }, select: VIEW }) : null;
    },
    async endOverlap(id) {
      const { count } = await client.apiClient.updateMany({ where: { id }, data: { previousSecretCipher: null, previousSecretUntil: null } });
      return count === 1 ? client.apiClient.findUnique({ where: { id }, select: VIEW }) : null;
    },
    async delete(id) {
      const row = await client.apiClient.findUnique({ where: { id }, select: VIEW });
      if (!row) return null;
      const { count } = await client.apiClient.deleteMany({ where: { id } });
      return count === 1 ? row : null;
    },
    async touch(id, at) {
      await client.apiClient.updateMany({ where: { id }, data: { lastUsedAt: at } });
    },
    find(id) {
      return client.apiClient.findUnique({ where: { id }, select: VIEW });
    },
    async recordUse(id, at, outcome) {
      const day = usageDay(at);
      await client.apiClientUsage.upsert({
        where: { clientId_day: { clientId: id, day } },
        create: { clientId: id, day, [outcome]: 1 },
        update: { [outcome]: { increment: 1 } },
      });
    },
    usage(id, since) {
      return client.apiClientUsage.findMany({
        where: { clientId: id, day: { gte: usageDay(since) } },
        orderBy: { day: "desc" },
        select: { day: true, ok: true, limited: true, failed: true },
      });
    },
    async usageByClient(since) {
      const rows = await client.apiClientUsage.findMany({
        where: { day: { gte: usageDay(since) } },
        orderBy: { day: "desc" },
        select: { clientId: true, day: true, ok: true, limited: true, failed: true },
      });
      const byClient = new Map<string, ApiUsageDay[]>();
      for (const { clientId, ...day } of rows) {
        const list = byClient.get(clientId);
        if (list) list.push(day);
        else byClient.set(clientId, [day]);
      }
      return byClient;
    },
    async pruneUsageBefore(day) {
      const { count } = await client.apiClientUsage.deleteMany({ where: { day: { lt: day } } });
      return count;
    },
  };
}
