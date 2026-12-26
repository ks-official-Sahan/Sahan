import { Prisma } from "@prisma/client";

import type { MediaAccountHealthRow, MediaFileList, MediaStatFile, MediaStatsRepo, MediaStorageGroup } from "../media-stats";
import type { DbClient } from "./client";
import { table } from "./raw";

// Raw SQL, so one statement gives a list and the totals behind it. A sum of
// sizes is a bigint: Number is exact up to 9 PB, far past any library here.
// shortcut: the lists scan media_assets in full, add an index on sizeBytes when it passes some 100,000 rows.

type Big = bigint | number;
const big = (value: Big | null) => (value === null ? null : Number(value));

/** LOCAL rows carry the default accountId, but no account holds them. */
const ACCOUNT = Prisma.raw(`CASE WHEN m."provider" = 'LOCAL' THEN NULL ELSE m."accountId" END AS "accountId"`);
const FILE = Prisma.raw(`m."id", m."title", m."publicId", m."url", m."kind"::text AS "kind", CASE WHEN m."provider" = 'LOCAL' THEN NULL ELSE m."accountId" END AS "accountId", m."sizeBytes"`);

function toList(rows: Array<MediaStatFile & { total: Big; bytes: Big }>): MediaFileList {
  return {
    total: Number(rows[0]?.total ?? 0),
    bytes: Number(rows[0]?.bytes ?? 0),
    files: rows.map(({ id, title, publicId, url, kind, accountId, sizeBytes }) => ({ id, title, publicId, url, kind, accountId, sizeBytes })),
  };
}

export function mediaStatsRepo(client: DbClient): MediaStatsRepo {
  return {
    async storageGroups() {
      const rows = await client.$queryRaw<Array<Omit<MediaStorageGroup, "bytes"> & { bytes: Big }>>`
        SELECT ${ACCOUNT}, m."kind"::text AS "kind", count(*)::int AS "files", sum(m."sizeBytes") AS "bytes"
        FROM ${table("media_assets")} m
        GROUP BY 1, 2`;
      return rows.map((row) => ({ ...row, bytes: Number(row.bytes) }));
    },
    uploadsPerDay(days) {
      return client.$queryRaw<Array<{ day: string; uploads: number }>>`
        WITH days AS (
          SELECT generate_series(
            date_trunc('day', now() AT TIME ZONE 'UTC') - make_interval(days => ${days - 1}::int),
            date_trunc('day', now() AT TIME ZONE 'UTC'),
            interval '1 day'
          ) AS day
        ),
        uploads AS (
          SELECT date_trunc('day', "createdAt") AS day, count(*)::int AS n
          FROM ${table("media_assets")}
          WHERE "origin" = 'UPLOAD' AND "createdAt" >= (SELECT min(day) FROM days)
          GROUP BY 1
        )
        SELECT to_char(days.day, 'YYYY-MM-DD') AS "day", COALESCE(uploads.n, 0) AS "uploads"
        FROM days LEFT JOIN uploads ON uploads.day = days.day
        ORDER BY days.day`;
    },
    largest(limit) {
      return client.$queryRaw<MediaStatFile[]>`
        SELECT ${FILE} FROM ${table("media_assets")} m
        ORDER BY m."sizeBytes" DESC, m."id" LIMIT ${limit}`;
    },
    async unused(limit) {
      // Post covers and project images saved before uses were recorded have no
      // media_usages row; the library calls them used too (findWithUsages).
      return toList(await client.$queryRaw`
        SELECT ${FILE}, count(*) OVER () AS "total", sum(m."sizeBytes") OVER () AS "bytes"
        FROM ${table("media_assets")} m
        WHERE m."origin" = 'UPLOAD'
          AND NOT EXISTS (SELECT 1 FROM ${table("media_usages")} u WHERE u."mediaId" = m."id")
          AND NOT EXISTS (SELECT 1 FROM ${table("posts")} p WHERE p."coverMediaId" = m."id")
          AND NOT EXISTS (SELECT 1 FROM ${table("projects")} j WHERE j."image" ->> 'mediaId' = m."id")
        ORDER BY m."sizeBytes" DESC, m."id" LIMIT ${limit}`);
    },
    async imagesWithoutAlt(limit) {
      return toList(await client.$queryRaw`
        SELECT ${FILE}, count(*) OVER () AS "total", sum(m."sizeBytes") OVER () AS "bytes"
        FROM ${table("media_assets")} m
        WHERE m."origin" = 'UPLOAD' AND m."kind" = 'IMAGE' AND btrim(COALESCE(m."alt", '')) = ''
        ORDER BY m."createdAt" DESC, m."id" DESC LIMIT ${limit}`);
    },
    async accounts() {
      const rows = await client.$queryRaw<Array<Omit<MediaAccountHealthRow, "storageCapBytes" | "measuredBytes"> & { storageCapBytes: Big | null; measuredBytes: Big | null }>>`
        SELECT "id", "name", "readOnly", "storageCapBytes", "creditCap", "testedAt", "testPassed", "measuredAt", "measuredBytes",
               CASE WHEN jsonb_typeof("measurement" #> '{cloudinary,credits,used}') = 'number' THEN ("measurement" #>> '{cloudinary,credits,used}')::float8 END AS "creditsUsed"
        FROM ${table("media_accounts")}
        ORDER BY "createdAt", "id"`;
      return rows.map((row) => ({ ...row, storageCapBytes: big(row.storageCapBytes), measuredBytes: big(row.measuredBytes) }));
    },
  };
}
