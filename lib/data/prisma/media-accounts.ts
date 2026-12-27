import { Prisma, type MediaAccount } from "@prisma/client";
import { LEGACY_ACCOUNT_ID } from "@sahan-sac/media-kit/accounts";

import type { AccountFiles, MediaAccountPatch, MediaAccountRepo, MediaAccountRow } from "../media-accounts";
import type { DbClient } from "./client";
import { translateUnique } from "./errors";
import { table } from "./raw";

const toRow = (row: MediaAccount): MediaAccountRow => ({
  ...row,
  settings: row.settings as Record<string, string>,
  hints: row.hints as Record<string, string>,
  storageCapBytes: row.storageCapBytes === null ? null : Number(row.storageCapBytes),
  measuredBytes: row.measuredBytes === null ? null : Number(row.measuredBytes),
});

// Undefined leaves a column alone; null clears it (a JSON column needs DbNull for that).
const json = (value: unknown) => (value === null ? Prisma.DbNull : (value as Prisma.InputJsonValue | undefined));
const toColumns = ({ settings, hints, measurement, measurementState, ...rest }: MediaAccountPatch) => ({
  ...rest,
  settings: settings as Prisma.InputJsonValue | undefined,
  hints: hints as Prisma.InputJsonValue | undefined,
  measurement: json(measurement),
  measurementState: json(measurementState),
});

export function mediaAccountRepo(client: DbClient): MediaAccountRepo {
  return {
    async list() {
      return (await client.mediaAccount.findMany({ orderBy: [{ createdAt: "asc" }, { id: "asc" }] })).map(toRow);
    },
    async get(id) {
      const row = await client.mediaAccount.findUnique({ where: { id } });
      return row && toRow(row);
    },
    create({ id, provider, name, settings, sealed, hints, ...rest }) {
      return translateUnique(async () => {
        await client.mediaAccount.create({ data: { ...toColumns(rest), id, provider, name, settings, sealed, hints } });
      });
    },
    async update(id, patch) {
      const { count } = await client.mediaAccount.updateMany({ where: { id }, data: toColumns(patch) });
      return count > 0;
    },
    async replaceSealed(id, expected, sealed) {
      const { count } = await client.mediaAccount.updateMany({ where: { id, sealed: expected }, data: { sealed } });
      return count > 0;
    },
    async hold(id) {
      return (await client.$queryRaw<unknown[]>`SELECT id FROM ${table("media_accounts")} WHERE id = ${id} FOR KEY SHARE`).length > 0;
    },
    async holdAll() {
      return (await client.$queryRaw<Array<{ id: string }>>`SELECT id FROM ${table("media_accounts")} FOR KEY SHARE`).map((row) => row.id);
    },
    async lock(id) {
      return (await client.$queryRaw<unknown[]>`SELECT id FROM ${table("media_accounts")} WHERE id = ${id} FOR UPDATE`).length > 0;
    },
    async filesOf(id) {
      // Trash snapshots: lib/trash/media-file.ts. One without an account id is from before accounts existed.
      const [counts] = await client.$queryRaw<AccountFiles[]>`
        SELECT
          (SELECT count(*)::int FROM ${table("media_assets")} WHERE "accountId" = ${id} AND provider <> 'LOCAL') AS files,
          (SELECT count(*)::int FROM ${table("trash_items")}
            WHERE ("entityType" = 'MediaAsset' AND data->'asset'->>'provider' <> 'LOCAL' AND coalesce(nullif(data->'asset'->>'accountId', ''), ${LEGACY_ACCOUNT_ID}) = ${id})
               OR ("entityType" = 'Feedback' AND data->'row'->>'avatarAccountId' = ${id})) AS trashed,
          (SELECT count(*)::int FROM ${table("feedback")} WHERE "avatarAccountId" = ${id}) AS avatars,
          (SELECT count(*)::int FROM ${table("media_move_items")} AS i JOIN ${table("media_moves")} AS m ON m.id = i."moveId"
            WHERE (i."fromAccountId" = ${id} AND i.state IN ('waiting', 'copied', 'switched'))
               OR (m."toAccountId" = ${id} AND (i.state IN ('waiting', 'copied') OR (i.state IN ('failed', 'undone') AND i."cleanAfter" IS NOT NULL)))) AS moving`;
      return counts;
    },
    async remove(id) {
      const { count } = await client.mediaAccount.deleteMany({ where: { id } });
      return count > 0;
    },
  };
}
