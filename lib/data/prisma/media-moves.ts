import { randomUUID } from "node:crypto";

import { Prisma } from "@prisma/client";
import { LEGACY_ACCOUNT_ID } from "@sahan-sac/media-kit/accounts";

import type { ClaimedItem, MediaMoveItemRow, MediaMoveRepo, MediaMoveRow, MovableFile, MoveCount, MoveItemPatch } from "../media-moves";
import type { DbClient } from "./client";
import { isAddressUsed, replaceAddress } from "./media-addresses";
import { table } from "./raw";

// Raw SQL throughout: claims need SKIP LOCKED, and media-moves.db.test.ts runs
// the same statements on an in-memory Postgres.

/** Rows sent in one statement when a move starts. */
const INSERT_BATCH = 500;

/** Times are stored without a zone, in UTC. */
const at = (date: Date) => Prisma.sql`${date.toISOString()}::timestamp`;

/** One file, so two open items can never have the same. */
const openKeyOf = (file: Pick<MovableFile, "fromAccountId" | "fromPublicId" | "resourceType">) => `${file.fromAccountId}|${file.resourceType}|${file.fromPublicId}`;

const PATCHES = {
  toPublicId: "text",
  toUrl: "text",
  sha256: "text",
  sizeBytes: "integer",
  state: "text",
  error: "text",
  attempts: "integer",
  openKey: "text",
  claimToken: "text",
  claimedUntil: "timestamp",
  switchedAt: "timestamp",
  cleanAfter: "timestamp",
} as const satisfies Record<keyof MoveItemPatch, string>;

export function mediaMoveRepo(client: DbClient): MediaMoveRepo {
  const moves = table("media_moves");
  const items = table("media_move_items");
  const one = async (query: Prisma.Sql) => (await client.$queryRaw<ClaimedItem[]>(query))[0] ?? null;

  /** Claims the first row `pick` finds. A row another run is looking at is skipped, not waited for. */
  const claim = (pick: Prisma.Sql, { token, now, until }: { token: string; now: Date; until: Date }) =>
    one(Prisma.sql`UPDATE ${items} AS i SET "claimToken" = ${token}, "claimedUntil" = ${at(until)}, "updatedAt" = ${at(now)}
      FROM ${moves} AS m WHERE m.id = i."moveId" AND i.id = (${pick} LIMIT 1 FOR UPDATE OF c SKIP LOCKED) RETURNING i.*, m."toAccountId", m."createdById" AS "startedBy"`);
  /** Uploads as files that can move. */
  const uploads = (where: Prisma.Sql) => Prisma.sql`
        SELECT 'MediaAsset' AS "entityType", id AS "entityId", coalesce(nullif(title, ''), nullif(alt, ''), "publicId") AS label,
          CASE WHEN kind::text IN ('VIDEO', 'AUDIO') THEN 'video' ELSE 'image' END AS "resourceType", format, folder, "sizeBytes",
          provider::text AS "fromProvider", "accountId" AS "fromAccountId", "publicId" AS "fromPublicId", url AS "fromUrl"
        FROM ${table("media_assets")} WHERE ${where} AND provider <> 'LOCAL' AND origin <> 'SITE' AND "publicId" IS NOT NULL`;
  const free = (now: Date) => Prisma.sql`(c."claimedUntil" IS NULL OR c."claimedUntil" < ${at(now)})`;

  return {
    async filesOn(accountId) {
      // Trash snapshots: lib/trash/media-file.ts. One without an account id is from before accounts existed.
      return client.$queryRaw<MovableFile[]>(Prisma.sql`${uploads(Prisma.sql`"accountId" = ${accountId}`)}
        UNION ALL
        SELECT 'Feedback', id, name, 'image', 'webp', 'feedback', 0,
          CASE WHEN "avatarUrl" LIKE 'https://res.cloudinary.com/%' THEN 'CLOUDINARY' ELSE 'R2' END, "avatarAccountId", "avatarPublicId", "avatarUrl"
        FROM ${table("feedback")} WHERE "avatarAccountId" = ${accountId} AND "avatarPublicId" IS NOT NULL AND "avatarUrl" IS NOT NULL
        UNION ALL
        SELECT 'TrashItem', id, label,
          CASE WHEN data->'asset'->>'kind' IN ('VIDEO', 'AUDIO') THEN 'video' ELSE 'image' END,
          coalesce(data->'asset'->>'format', 'webp'), coalesce(data->'asset'->>'folder', 'feedback'), coalesce((data->'asset'->>'sizeBytes')::int, 0),
          coalesce(data->'asset'->>'provider', CASE WHEN data->'row'->>'avatarUrl' LIKE 'https://res.cloudinary.com/%' THEN 'CLOUDINARY' ELSE 'R2' END),
          ${accountId}, coalesce(data->'asset'->>'publicId', data->'row'->>'avatarPublicId'), coalesce(data->'asset'->>'url', data->'row'->>'avatarUrl')
        FROM ${table("trash_items")}
        WHERE ("entityType" = 'MediaAsset' AND data->'asset'->>'provider' <> 'LOCAL' AND data->'asset'->>'publicId' IS NOT NULL AND data->'asset'->>'url' IS NOT NULL
            AND coalesce(data->'asset'->>'origin', 'UPLOAD') <> 'SITE' AND coalesce(nullif(data->'asset'->>'accountId', ''), ${LEGACY_ACCOUNT_ID}) = ${accountId})
          OR ("entityType" = 'Feedback' AND data->'row'->>'avatarAccountId' = ${accountId} AND data->'row'->>'avatarPublicId' IS NOT NULL AND data->'row'->>'avatarUrl' IS NOT NULL)`);
    },
    async siteFilesOn(accountId) {
      const [row] = await client.$queryRaw<Array<{ files: number }>>(
        Prisma.sql`SELECT count(*)::int AS files FROM ${table("media_assets")} WHERE "accountId" = ${accountId} AND provider <> 'LOCAL' AND origin = 'SITE'`
      );
      return row.files;
    },
    async chosen(mediaIds) {
      if (mediaIds.length === 0) return { files: [], siteFiles: 0 };
      const ids = Prisma.sql`id IN (${Prisma.join([...mediaIds])})`;
      const files = await client.$queryRaw<MovableFile[]>(uploads(ids));
      const [site] = await client.$queryRaw<Array<{ files: number }>>(Prisma.sql`SELECT count(*)::int AS files FROM ${table("media_assets")} WHERE ${ids} AND origin = 'SITE'`);
      return { files, siteFiles: site.files };
    },
    async create({ id, fromAccountId, toAccountId, createdById }) {
      const now = at(new Date());
      await client.$executeRaw(Prisma.sql`INSERT INTO ${moves} (id, "fromAccountId", "toAccountId", "createdById", "createdAt", "updatedAt") VALUES (${id}, ${fromAccountId}, ${toAccountId}, ${createdById}, ${now}, ${now})`);
    },
    async addItems(moveId, files) {
      let added = 0;
      const now = at(new Date());
      for (let start = 0; start < files.length; start += INSERT_BATCH) {
        const rows = files.slice(start, start + INSERT_BATCH).map((file) => ({ ...file, id: randomUUID(), openKey: openKeyOf(file) }));
        added += await client.$executeRaw(Prisma.sql`
          INSERT INTO ${items} (id, "moveId", "entityType", "entityId", label, "resourceType", format, folder, "sizeBytes", "fromProvider", "fromAccountId", "fromPublicId", "fromUrl", "openKey", "createdAt", "updatedAt")
          SELECT v.id, ${moveId}, v."entityType", v."entityId", v.label, v."resourceType", v.format, v.folder, v."sizeBytes", v."fromProvider", v."fromAccountId", v."fromPublicId", v."fromUrl", v."openKey", ${now}, ${now}
          FROM jsonb_populate_recordset(NULL::${items}, ${JSON.stringify(rows)}::text::jsonb) AS v
          ON CONFLICT ("openKey") DO NOTHING`);
      }
      return added;
    },
    async get(id) {
      return (await client.$queryRaw<MediaMoveRow[]>(Prisma.sql`SELECT * FROM ${moves} WHERE id = ${id}`))[0] ?? null;
    },
    list: (take) => client.$queryRaw<MediaMoveRow[]>(Prisma.sql`SELECT * FROM ${moves} ORDER BY "createdAt" DESC, id DESC LIMIT ${take}`),
    async counts(moveIds) {
      if (moveIds.length === 0) return [];
      return client.$queryRaw<MoveCount[]>(
        Prisma.sql`SELECT "moveId", state, count(*)::int AS files, sum("sizeBytes")::float8 AS bytes FROM ${items} WHERE "moveId" IN (${Prisma.join([...moveIds])}) GROUP BY "moveId", state`
      );
    },
    async items(moveId, states, take, skip = 0) {
      return client.$queryRaw<MediaMoveItemRow[]>(Prisma.sql`SELECT * FROM ${items} WHERE "moveId" = ${moveId} AND state IN (${Prisma.join([...states])}) ORDER BY label, id LIMIT ${take} OFFSET ${skip}`);
    },
    item: (id) => one(Prisma.sql`SELECT i.*, m."toAccountId", m."createdById" AS "startedBy" FROM ${items} AS i JOIN ${moves} AS m ON m.id = i."moveId" WHERE i.id = ${id}`),
    async setState(id, from, to, note = null) {
      const count = await client.$executeRaw(Prisma.sql`UPDATE ${moves} SET state = ${to}, note = ${note}, "updatedAt" = ${at(new Date())} WHERE id = ${id} AND state IN (${Prisma.join([...from])})`);
      return count > 0;
    },
    async finish(id) {
      // Two statements: the second sees what a retry committed while the first waited for it.
      await client.$queryRaw(Prisma.sql`SELECT id FROM ${moves} WHERE id = ${id} FOR UPDATE`);
      const count = await client.$executeRaw(Prisma.sql`UPDATE ${moves} SET state = 'finished', note = NULL, "updatedAt" = ${at(new Date())}
        WHERE id = ${id} AND state = 'running' AND NOT EXISTS (SELECT 1 FROM ${items} AS i WHERE i."moveId" = ${id} AND i.state IN ('waiting', 'copied'))`);
      return count > 0;
    },
    // A file already copied first: it only needs its switch.
    claimNext: (moveId, input) =>
      claim(
        Prisma.sql`SELECT c.id FROM ${items} AS c JOIN ${moves} AS r ON r.id = c."moveId" WHERE c."moveId" = ${moveId} AND r.state = 'running' AND c.state IN ('waiting', 'copied') AND ${free(input.now)} ORDER BY c.state, c.attempts, c."createdAt", c.id`,
        input
      ),
    claimSwitched: (id, input) => claim(Prisma.sql`SELECT c.id FROM ${items} AS c WHERE c.id = ${id} AND c.state = 'switched' AND ${free(input.now)}`, input),
    claimCleanUp: (input) => claim(Prisma.sql`SELECT c.id FROM ${items} AS c WHERE c."cleanAfter" <= ${at(input.now)} AND c.state IN ('switched', 'failed', 'undone') AND ${free(input.now)} ORDER BY c."cleanAfter", c.id`, input),
    lockClaimed: (id, token) =>
      one(Prisma.sql`SELECT i.*, m."toAccountId", m."createdById" AS "startedBy" FROM ${items} AS i JOIN ${moves} AS m ON m.id = i."moveId" WHERE i.id = ${id} AND i."claimToken" = ${token} FOR UPDATE OF i`),
    movedFrom: ({ accountId, publicId }) =>
      one(Prisma.sql`SELECT i.*, m."toAccountId", m."createdById" AS "startedBy" FROM ${items} AS i JOIN ${moves} AS m ON m.id = i."moveId"
        WHERE (i.state IN ('switched', 'done') AND i."fromAccountId" = ${accountId} AND i."fromPublicId" = ${publicId})
          OR (i.state = 'undone' AND m."toAccountId" = ${accountId} AND i."toPublicId" = ${publicId})
        ORDER BY i."switchedAt" DESC LIMIT 1`),
    async inFlight(moveId) {
      const [row] = await client.$queryRaw<Array<{ held: boolean }>>(
        Prisma.sql`SELECT EXISTS (SELECT 1 FROM ${items} WHERE "moveId" = ${moveId} AND state IN ('waiting', 'copied') AND "claimToken" IS NOT NULL AND "claimedUntil" > ${at(new Date())}) AS held`
      );
      return row.held;
    },
    async update(id, token, patch) {
      const set = Object.entries(patch).map(([name, value]) => {
        const type = PATCHES[name as keyof MoveItemPatch];
        if (!type) throw new Error(`Not a column of a move item: ${name}`);
        return Prisma.sql`${Prisma.raw(`"${name}"`)} = ${value instanceof Date ? value.toISOString() : value}::${Prisma.raw(type)}`;
      });
      const count = await client.$executeRaw(Prisma.sql`UPDATE ${items} SET ${Prisma.join([...set, Prisma.sql`"updatedAt" = ${at(new Date())}`])} WHERE id = ${id} AND "claimToken" = ${token}`);
      return count > 0;
    },
    async retryFailed(moveId) {
      await client.$queryRaw(Prisma.sql`SELECT id FROM ${moves} WHERE id = ${moveId} FOR UPDATE`);
      const failed = await client.$queryRaw<MediaMoveItemRow[]>(Prisma.sql`SELECT i.* FROM ${items} AS i WHERE i."moveId" = ${moveId} AND i.state = 'failed' AND (i."claimedUntil" IS NULL OR i."claimedUntil" < ${at(new Date())})
        AND NOT EXISTS (SELECT 1 FROM ${items} AS o WHERE o."fromAccountId" = i."fromAccountId" AND o."fromPublicId" = i."fromPublicId" AND o."resourceType" = i."resourceType" AND o.state IN ('switched', 'done'))
        ORDER BY i.id FOR UPDATE OF i`);
      if (failed.length === 0) return 0;
      const taken = new Set(
        (await client.$queryRaw<Array<{ openKey: string }>>(Prisma.sql`SELECT "openKey" FROM ${items} WHERE "openKey" IN (${Prisma.join(failed.map(openKeyOf))})`)).map((row) => row.openKey)
      );
      const rows = failed.filter((item) => !taken.has(openKeyOf(item))).map((item) => ({ id: item.id, openKey: openKeyOf(item) }));
      if (rows.length === 0) return 0;
      return client.$executeRaw(Prisma.sql`
        UPDATE ${items} AS i SET state = 'waiting', error = NULL, attempts = 0, "toPublicId" = CASE WHEN i."cleanAfter" IS NULL THEN NULL ELSE i."toPublicId" END, "cleanAfter" = NULL, "openKey" = v."openKey", "claimToken" = NULL, "claimedUntil" = NULL, "updatedAt" = ${at(new Date())}
        FROM jsonb_populate_recordset(NULL::${items}, ${JSON.stringify(rows)}::text::jsonb) AS v WHERE i.id = v.id`);
    },
    async dropWaiting(moveId, now) {
      return client.$executeRaw(Prisma.sql`
        UPDATE ${items} AS i SET state = 'failed', error = 'The move was cancelled before this file.', "openKey" = NULL, "cleanAfter" = CASE WHEN i."toPublicId" IS NULL THEN NULL ELSE ${at(now)} END, "updatedAt" = ${at(now)}
        WHERE i.id IN (SELECT c.id FROM ${items} AS c WHERE c."moveId" = ${moveId} AND c.state IN ('waiting', 'copied') AND (c."claimToken" IS NULL OR ${free(now)}) FOR UPDATE)`);
    },
    async stalled(before) {
      const rows = await client.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT m.id FROM ${moves} AS m WHERE m."updatedAt" < ${at(before)}
          AND (m.state = 'running' OR (m.state = 'finished' AND EXISTS (SELECT 1 FROM ${items} AS o WHERE o."moveId" = m.id AND o.state IN ('waiting', 'copied'))))
          AND NOT EXISTS (SELECT 1 FROM ${items} AS i WHERE i."moveId" = m.id AND i."updatedAt" >= ${at(before)}) ORDER BY m."createdAt"`);
      return rows.map((row) => row.id);
    },
    corrections: (text, since) =>
      client.$queryRaw<Array<{ from: string; to: string }>>(Prisma.sql`
        SELECT "fromUrl" AS "from", "toUrl" AS "to" FROM ${items} WHERE "switchedAt" > ${at(since)} AND state IN ('switched', 'done') AND strpos(${text}, "fromPublicId") > 0
        UNION ALL
        SELECT "toUrl", "fromUrl" FROM ${items} WHERE "switchedAt" > ${at(since)} AND state = 'undone' AND strpos(${text}, "toPublicId") > 0`),
    replaceAddress: (from, to) => replaceAddress(client, from, to),
    isAddressUsed: (file) => isAddressUsed(client, file),
  };
}
