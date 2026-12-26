import { UPLOAD_CHAIN_TYPES, type MediaUploadChainRepo, type MediaUploadChainRow } from "../media-upload-chains";
import type { DbClient } from "./client";
import { table } from "./raw";

export function mediaUploadChainRepo(client: DbClient): MediaUploadChainRepo {
  return {
    list() {
      return client.mediaUploadChain.findMany({ where: { type: { in: [...UPLOAD_CHAIN_TYPES] } } }) as Promise<MediaUploadChainRow[]>;
    },
    async replace(type, expected, accountIds, updatedById) {
      const { count } =
        expected === null
          ? await client.mediaUploadChain.createMany({ data: accountIds ? [{ type, accountIds, updatedById }] : [], skipDuplicates: true })
          : accountIds === null
            ? await client.mediaUploadChain.deleteMany({ where: { type, accountIds: { equals: expected } } })
            : await client.mediaUploadChain.updateMany({ where: { type, accountIds: { equals: expected } }, data: { accountIds, updatedById } });
      return count > 0;
    },
    async append(type, accountId, updatedById) {
      const { count } = await client.mediaUploadChain.updateMany({ where: { type, NOT: { accountIds: { has: accountId } } }, data: { accountIds: { push: accountId }, updatedById } });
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
