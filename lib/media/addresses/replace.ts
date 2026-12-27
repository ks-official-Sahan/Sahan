import "server-only";

import { LEGACY_ACCOUNT_ID } from "@sahan-sac/media-kit/accounts";
import { Prisma } from "@prisma/client";

import { sanitizeRich } from "@/lib/cms/rich-text";
import type { MediaProvider } from "@/lib/data/media";
import type { DbClient } from "@/lib/data/prisma/client";
import { table } from "@/lib/data/prisma/raw";

import { addressNeedle, addressSwapper, mapStrings, usesAddress } from "./match";
import { type Place, PLACES } from "./places";

// Replaces one file's address in every place that stores it, inside the
// caller's transaction: one search over all places, then at most one read and
// one write per place that has it. `updatedAt` is left as it was on purpose, so
// an editor opened before the change can still save (see correctAddresses).
// shortcut: the search reads every text in full, about one pass over the content
// tables per file; add trigram indexes when that takes more than a second.

/** Where one file is stored. */
export interface FileLocation {
  provider: MediaProvider;
  accountId: string;
  publicId: string;
  url: string;
}

/** Something whose stored or shown address changed, with what names its pages (Place.refresh). */
export interface ChangedEntity {
  entity: string;
  id: string;
  refresh: Record<string, string | null>;
}

type Values = Record<string, unknown>;
interface Row {
  id: string;
  data: Values;
  refresh: ChangedEntity["refresh"];
}

/** A column name from places.ts, quoted. Never pass a value. */
function column(name: string): Prisma.Sql {
  if (!/^[A-Za-z]+$/.test(name)) throw new Error(`Not a column name: ${name}`);
  return Prisma.raw(`"${name}"`);
}

const keyOf = (place: Place) => column(place.key ?? "id");

const columnsOf = ({ columns, file }: Place) => [...new Set([...Object.keys(columns), ...(file ? Object.values(file) : [])])];

const objectOf = (names: readonly string[]) =>
  names.length === 0 ? Prisma.sql`'{}'::jsonb` : Prisma.sql`jsonb_build_object(${Prisma.join(names.map((name) => Prisma.sql`${name}::text, ${column(name)}`))})`;

/** The rows that may hold the file, by place. Coarse: the matcher decides on the values. */
async function candidates(client: DbClient, file: FileLocation, lock: boolean): Promise<Array<{ place: Place; rows: Row[] }>> {
  // Every text contains the empty one, so every row would be read and locked.
  if (!file.publicId) throw new Error("The file has no public id");
  const searches = PLACES.map((place, index) => {
    const found = columnsOf(place).map((name) => Prisma.sql`strpos(${column(name)}::text, needle.in_address) > 0 OR strpos(${column(name)}::text, needle.in_file_id) > 0`);
    return Prisma.sql`SELECT ${index}::int AS place, ${keyOf(place)} AS id FROM ${table(place.table)}, needle WHERE ${Prisma.join(found, " OR ")}`;
  });
  const hits = await client.$queryRaw<Array<{ place: number; id: string }>>(
    Prisma.sql`WITH needle(in_address, in_file_id) AS (VALUES (${addressNeedle(file.url)}::text, ${file.publicId}::text)) ${Prisma.join(searches, " UNION ALL ")}`
  );

  const out: Array<{ place: Place; rows: Row[] }> = [];
  for (const [index, place] of PLACES.entries()) {
    const ids = hits.filter((hit) => hit.place === index).map((hit) => hit.id);
    if (ids.length === 0) continue;
    // In key order, so two runs lock rows in the same order.
    const rows = await client.$queryRaw<Row[]>(
      Prisma.sql`SELECT ${keyOf(place)} AS id, ${objectOf(columnsOf(place))} AS data, ${objectOf(place.refresh ?? [])} AS refresh
        FROM ${table(place.table)} WHERE ${keyOf(place)} IN (${Prisma.join(ids)}) ORDER BY ${keyOf(place)} ${lock ? Prisma.sql`FOR UPDATE` : Prisma.empty}`
    );
    out.push({ place, rows });
  }
  return out;
}

const AVATAR = { accountId: "avatarAccountId", publicId: "avatarPublicId", url: "avatarUrl" };
const ASSET = { accountId: "accountId", publicId: "publicId", url: "url", provider: "provider" };

/** `row` with the file it names moved, or the same `row` when it names another file. */
function moveFile(row: Values, names: NonNullable<Place["file"]>, from: FileLocation, to: FileLocation): Values {
  const url = row[names.url];
  const byId =
    (row[names.accountId] ?? LEGACY_ACCOUNT_ID) === from.accountId && row[names.publicId] === from.publicId && (!names.provider || row[names.provider] === from.provider);
  if (!byId && !(typeof url === "string" && usesAddress(url, from.url))) return row;
  return {
    ...row,
    [names.accountId]: to.accountId,
    [names.publicId]: to.publicId,
    [names.url]: to.url,
    ...(names.provider ? { [names.provider]: to.provider } : {}),
  };
}

/** A trash snapshot with the deleted file (or Feedback avatar) it would purge moved: the shapes of lib/trash/media-file.ts. */
function moveTrashed(data: unknown, from: FileLocation, to: FileLocation): unknown {
  const snapshot = data as { asset?: Values; row?: Values } | null;
  if (snapshot?.asset) {
    const asset = moveFile(snapshot.asset, ASSET, from, to);
    return asset === snapshot.asset ? data : { ...snapshot, asset };
  }
  if (snapshot?.row?.avatarPublicId) {
    const row = moveFile(snapshot.row, AVATAR, from, to);
    return row === snapshot.row ? data : { ...snapshot, row };
  }
  return data;
}

/** The columns of one row that change when the file moves; null when it does not use the file. */
function changesIn(place: Place, before: Values, from: FileLocation, to: FileLocation, swap: (text: string) => string): Values | null {
  const swapHtml = (text: string) => {
    const next = swap(text);
    return next === text ? text : sanitizeRich(next);
  };
  const after = place.file ? moveFile(before, place.file, from, to) : { ...before };
  for (const [name, kind] of Object.entries(place.columns)) {
    if (name === place.file?.url) continue;
    const value = place.model === "TrashItem" ? moveTrashed(after[name], from, to) : after[name];
    // Inside a trashed post, the copies that are rendered are sanitized like the columns they came from.
    const rendered = (key: string) => kind === "html" || (place.model === "TrashItem" && (key === "contentHtml" || key === "html"));
    after[name] = mapStrings(value, (text, key) => (rendered(key) ? swapHtml(text) : swap(text)));
  }
  const changed = Object.entries(after).filter(([name, value]) => value !== before[name]);
  return changed.length === 0 ? null : Object.fromEntries(changed);
}

/** Writes every changed row of a place in one statement. A column a row does not name keeps its value. */
async function write(client: DbClient, place: Place, rows: Array<{ id: string; changes: Values }>): Promise<void> {
  const names = [...new Set(rows.flatMap(({ changes }) => Object.keys(changes)))];
  const set = names.map((name) => Prisma.sql`${column(name)} = COALESCE(v.${column(name)}, t.${column(name)})`);
  const values = JSON.stringify(rows.map(({ id, changes }) => ({ ...changes, [place.key ?? "id"]: id })));
  await client.$executeRaw(
    Prisma.sql`UPDATE ${table(place.table)} AS t SET ${Prisma.join(set)}
      FROM jsonb_populate_recordset(NULL::${table(place.table)}, ${values}::text::jsonb) AS v WHERE t.${keyOf(place)} = v.${keyOf(place)}`
  );
}

/**
 * Moves one file from `from` to `to` everywhere it is saved. Call it inside a
 * transaction. Returns what changed, plus posts whose cover is the file, as
 * their pages show it through the library row.
 */
export async function replaceAddress(tx: DbClient, from: FileLocation, to: FileLocation): Promise<ChangedEntity[]> {
  const swap = addressSwapper([{ from: from.url, to: to.url }]);
  const changed: ChangedEntity[] = [];
  for (const { place, rows } of await candidates(tx, from, true)) {
    const updates = rows.flatMap(({ id, data }) => {
      const changes = changesIn(place, data, from, to, swap);
      return changes ? [{ id, changes }] : [];
    });
    if (updates.length === 0) continue;
    await write(tx, place, updates);
    const ids = new Set(updates.map(({ id }) => id));
    changed.push(...rows.filter(({ id }) => ids.has(id)).map(({ id, refresh }) => ({ entity: place.model, id, refresh })));
  }

  const assets = changed.filter(({ entity }) => entity === "MediaAsset").map(({ id }) => id);
  if (assets.length === 0) return changed;
  const covers = await tx.$queryRaw<Array<Omit<ChangedEntity, "entity">>>(
    Prisma.sql`SELECT id, ${objectOf(["slug", "status"])} AS refresh FROM ${table("posts")} WHERE "coverMediaId" IN (${Prisma.join(assets)}) ORDER BY id`
  );
  const known = new Set(changed.filter(({ entity }) => entity === "Post").map(({ id }) => id));
  return [...changed, ...covers.filter(({ id }) => !known.has(id)).map((post) => ({ entity: "Post", ...post }))];
}

/** Any other location: what a row would change to is not kept. */
const ELSEWHERE: FileLocation = { provider: "R2", accountId: "-", publicId: "-", url: "https://elsewhere.invalid/-" };

/** Whether anything still names the file at this location: exactly the rows replaceAddress() would change. */
export async function isAddressUsed(client: DbClient, file: FileLocation): Promise<boolean> {
  const swap = addressSwapper([{ from: file.url, to: ELSEWHERE.url }]);
  return (await candidates(client, file, false)).some(({ place, rows }) => rows.some(({ data }) => changesIn(place, data, file, ELSEWHERE, swap) !== null));
}
