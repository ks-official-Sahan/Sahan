import { Prisma, type MediaAccount } from "@prisma/client";

import type { MediaAccountPatch, MediaAccountRepo, MediaAccountRow } from "../media-accounts";
import type { DbClient } from "./client";
import { translateUnique } from "./errors";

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
    async remove(id) {
      const { count } = await client.mediaAccount.deleteMany({ where: { id } });
      return count > 0;
    },
  };
}
