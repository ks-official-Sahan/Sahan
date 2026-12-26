import { UPLOAD_CHAIN_TYPES, type MediaUploadChainRepo, type MediaUploadChainRow } from "../media-upload-chains";
import type { DbClient } from "./client";
import { table } from "./raw";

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
    async dropAccount(accountId, updatedById) {
      await client.$executeRaw`
        UPDATE ${table("media_upload_chains")}
        SET "accountIds" = array_remove("accountIds", ${accountId}), "updatedById" = ${updatedById}, "updatedAt" = CURRENT_TIMESTAMP
        WHERE ${accountId} = ANY("accountIds")`;
      await client.$executeRaw`DELETE FROM ${table("media_upload_chains")} WHERE cardinality("accountIds") = 0`;
    },
  };
}
