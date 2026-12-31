import { restoreBackup } from "@/lib/backup/restore";
import { type BackupDb, qualified, type Query, readSchema } from "@/lib/backup/sql";

import { allowWrites, closeForWrites } from "./fence";

// Makes one database's schema an exact, checked copy of the other's. The
// target keeps its old content until everything is in and checked: one
// transaction replaces it all, or nothing.

/** Prisma's own record: each database keeps the one of its own migrations. */
const MIGRATIONS = "_prisma_migrations";
/** Rows per round trip. */
const FETCH_ROWS = 1000;
/** shortcut: the copy is held in memory; past this, copy table by table from a machine without a 60 s limit. */
export const MAX_COPY_BYTES = 150 * 1024 * 1024;

export interface CopyResult {
  tables: number;
  rows: number;
}

interface Snapshot {
  tables: { name: string; rows: number; columns: [string, string][] }[];
  data: Map<string, string[]>;
  digests: Map<string, string>;
  migrations: string;
}

async function appliedMigrations(query: Query, schema: string): Promise<string> {
  const rows = await query<{ name: string }>(
    `SELECT migration_name AS name FROM ${qualified(schema, MIGRATIONS)} WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name`
  );
  return rows.map((row) => row.name).join("\n");
}

/** Row count and content hash of each table. jsonb text does not depend on the order of the columns. */
async function digestsOf(query: Query, schema: string, tables: readonly string[]): Promise<Map<string, string>> {
  const rows = await query<{ name: string; digest: string }>(
    tables
      .map((name) => `SELECT '${name}' AS name, count(*) || ':' || coalesce(sum(hashtextextended(to_jsonb(t)::text, 0)::numeric), 0) AS digest FROM ${qualified(schema, name)} t`)
      .join(" UNION ALL ")
  );
  return new Map(rows.map((row) => [row.name, row.digest]));
}

async function readSnapshot(source: BackupDb, schema: string, timeoutMs: number): Promise<Snapshot> {
  return source.transaction(
    async (query) => {
      await query("SET LOCAL timezone = 'UTC'");
      const found = await readSchema(query, schema);
      found.tables.delete(MIGRATIONS);
      if (found.tables.size === 0) throw new Error(`The source has no tables in "${schema}"`);
      const names = [...found.tables.keys()];
      const migrations = await appliedMigrations(query, schema);
      const data = new Map<string, string[]>();
      let bytes = 0;
      for (const [index, name] of names.entries()) {
        const lines: string[] = [];
        await query(`DECLARE standby_rows_${index} NO SCROLL CURSOR FOR SELECT row_to_json(t)::text AS j FROM ${qualified(schema, name)} t`);
        for (;;) {
          const batch = await query<{ j: string }>(`FETCH ${FETCH_ROWS} FROM standby_rows_${index}`);
          for (const { j } of batch) {
            lines.push(j);
            bytes += j.length;
          }
          if (bytes > MAX_COPY_BYTES) throw new Error(`The database is too large to copy in one run (over ${MAX_COPY_BYTES} bytes)`);
          if (batch.length < FETCH_ROWS) break;
        }
        data.set(name, lines);
      }
      return {
        tables: names.map((name) => ({ name, rows: data.get(name)!.length, columns: found.tables.get(name)!.map((column) => [column.name, column.type] as [string, string]) })),
        data,
        digests: await digestsOf(query, schema, names),
        migrations,
      };
    },
    { snapshot: true, timeoutMs }
  );
}

/** Refuses a target the copy could damage or could not match. */
async function checkTarget(query: Query, schema: string, source: Snapshot): Promise<void> {
  if ((await appliedMigrations(query, schema)) !== source.migrations) {
    throw new Error("The two databases have different migrations. Deploy the site again: a deploy migrates both.");
  }
  // TRUNCATE ... CASCADE would empty these too, and they belong to another app.
  const outside = await query<{ name: string }>(
    `SELECT DISTINCT sn.nspname || '.' || src.relname AS name
       FROM pg_constraint k
       JOIN pg_class src ON src.oid = k.conrelid JOIN pg_namespace sn ON sn.oid = src.relnamespace
       JOIN pg_class dst ON dst.oid = k.confrelid JOIN pg_namespace dn ON dn.oid = dst.relnamespace
      WHERE k.contype = 'f' AND dn.nspname = $1 AND sn.nspname <> $1`,
    [schema]
  );
  if (outside.length > 0) throw new Error(`Tables outside "${schema}" refer to it: ${outside.map((row) => row.name).join(", ")}`);
}

/**
 * Copies `schema` from `source` over `target`, and leaves the target closed for
 * other writes. Throws, with the target unchanged, when anything does not match.
 */
export async function copySchema(source: BackupDb, target: BackupDb, schema: string, timeoutMs: number): Promise<CopyResult> {
  const snapshot = await readSnapshot(source, schema, timeoutMs);
  const names = snapshot.tables.map((table) => table.name);
  const checked: BackupDb = {
    transaction: (fn, options) =>
      target.transaction(async (query) => {
        await query("SET LOCAL timezone = 'UTC'");
        await checkTarget(query, schema, snapshot);
        await allowWrites(query);
        await closeForWrites(query, schema);
        const result = await fn(query);
        const digests = await digestsOf(query, schema, names);
        const different = names.filter((name) => digests.get(name) !== snapshot.digests.get(name));
        if (different.length > 0) throw new Error(`The copy differs from the source in ${different.join(", ")}`);
        return result;
      }, options),
  };
  const restored = await restoreBackup(checked, snapshot, snapshot.data, { targetSchema: schema, mode: "replace", timeoutMs });
  return { tables: restored.tables.length, rows: restored.tables.reduce((sum, table) => sum + table.rows, 0) };
}
