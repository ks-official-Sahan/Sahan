import { UPLOAD_CHAIN_TYPES, type MediaUploadChainRepo, type MediaUploadChainRow } from "../media-upload-chains";
import type { DbClient } from "./client";

export function mediaUploadChainRepo(client: DbClient): MediaUploadChainRepo {
  return {
    list() {
      return client.mediaUploadChain.findMany({ where: { type: { in: [...UPLOAD_CHAIN_TYPES] } } }) as Promise<MediaUploadChainRow[]>;
    },
    async put({ type, accountIds, updatedById }) {
      const data = { accountIds, updatedById };
      await client.mediaUploadChain.upsert({ where: { type }, create: { type, ...data }, update: data });
    },
    async remove(type) {
      const { count } = await client.mediaUploadChain.deleteMany({ where: { type } });
      return count > 0;
    },
  };
}
