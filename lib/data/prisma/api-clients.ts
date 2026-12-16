import type { ApiClientRepo } from "../api-clients";
import type { DbClient } from "./client";

const VIEW = { id: true, name: true, keyId: true, lastUsedAt: true, createdAt: true } as const;

export function apiClientRepo(client: DbClient): ApiClientRepo {
  return {
    list() {
      return client.apiClient.findMany({ orderBy: { createdAt: "asc" }, select: VIEW });
    },
    count() {
      return client.apiClient.count();
    },
    findByKeyId(keyId) {
      return client.apiClient.findUnique({ where: { keyId }, select: { id: true, secretCipher: true, lastUsedAt: true } });
    },
    create(input) {
      return client.apiClient.create({ data: input, select: VIEW });
    },
    async rotate(id, secretCipher) {
      const { count } = await client.apiClient.updateMany({ where: { id }, data: { secretCipher } });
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
  };
}
