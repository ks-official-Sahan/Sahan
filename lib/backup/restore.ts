import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";

import type { EncryptionKey } from "./config";
import { type Manifest, type ManifestTable, unseal } from "./format";
import { type BackupDb, ident, parentsFirst, type Query, qualified, readSchema } from "./sql";

// Restore: verify everything first, then write everything in ONE transaction.
//
// loadBackup() downloads every table and checks its seal (AES-GCM: right
// key, right backup, right table), its SHA-256 and its row count before
// anything touches the database. restoreBackup() then inserts parents before
// children with json_populate_recordset(), resets sequences, and re-counts
// every table. Any failure rolls the whole restore back.

/** Approximate request size per INSERT. */
const CHUNK_BYTES = 2 * 1024 * 1024;

export type ReadObject = (objectName: string) => Promise<Buffer | null>;

/** Every table's NDJSON lines, verified. Throws on the first problem. */
export async function loadBackup(manifest: Manifest, read: ReadObject, keys: readonly EncryptionKey[]): Promise<Map<string, string[]>> {
  const key = keys.find((each) => each.id === manifest.keyId);
  if (!key) throw new Error(`Backup ${manifest.id} was sealed with key ${manifest.keyId}; set it as BACKUP_ENCRYPTION_KEY or in BACKUP_ENCRYPTION_KEY_PREVIOUS`);
  const tables = new Map<string, string[]>();
  for (const table of manifest.tables) {
    const sealed = await read(table.object);
    if (!sealed) throw new Error(`${table.name}: object ${table.object} is missing`);
    const gz = unseal(sealed, key, manifest.id, table.name);
    if (createHash("sha256").update(gz).digest("hex") !== table.sha256) throw new Error(`${table.name}: checksum does not match the manifest`);
    const lines = gunzipSync(gz).toString("utf8").split("\n").filter((line) => line.length > 0);
    if (lines.length !== table.rows) throw new Error(`${table.name}: ${lines.length} rows, the manifest says ${table.rows}`);
    tables.set(table.name, lines);
  }
  return tables;
}

export interface RestoreOptions {
  targetSchema: string;
  /** empty: refuse unless every target table is empty. replace: TRUNCATE them first (CASCADE). */
  mode: "empty" | "replace";
  /** Allow backup columns the target no longer has (their values are dropped). */
  allowColumnDrift?: boolean;
  timeoutMs?: number;
  /**
   * Tables left exactly as they are, even when the backup has them. The
   * restore then refuses when TRUNCATE ... CASCADE would reach a table outside
   * the restored set, and a restored row that references a preserved row which
   * no longer exists gets NULL there, or is skipped when the column is NOT NULL.
   */
  preserve?: readonly string[];
}

export interface RestoreResult {
  schema: string;
  tables: { name: string; rows: number }[];
  droppedColumns: string[];
  sequencesReset: number;
  /** References to preserved rows that no longer exist, set to NULL: "table.column" and how many rows. */
  detached: { column: string; rows: number }[];
  /** Rows left out because a NOT NULL reference pointed at a preserved row that no longer exists. */
  skipped: { table: string; rows: number }[];
}

function chunks(lines: string[]): string[][] {
  const out: string[][] = [];
  let current: string[] = [];
  let size = 0;
  for (const line of lines) {
    if (current.length > 0 && size + line.length > CHUNK_BYTES) {
      out.push(current);
      current = [];
      size = 0;
    }
    current.push(line);
    size += line.length + 1;
  }
  if (current.length > 0) out.push(current);
  return out;
}

/** What a restore needs to know about the tables. A stored backup's manifest fits. */
export interface RestoreSource {
  tables: Pick<ManifestTable, "name" | "rows" | "columns">[];
}

export async function restoreBackup(db: BackupDb, manifest: RestoreSource, data: Map<string, string[]>, options: RestoreOptions): Promise<RestoreResult> {
  const schema = options.targetSchema;
  return db.transaction(
    async (query) => {
      const target = await readSchema(query, schema);
      const preserve = new Set(options.preserve ?? []);
      const restored = manifest.tables.filter((table) => !preserve.has(table.name));
      const names = restored.map((table) => table.name);
      const missing = names.filter((name) => !target.tables.has(name));
      if (missing.length > 0) throw new Error(`Schema "${schema}" has no table ${missing.join(", ")}; create the schema first (pnpm db:migrate with DATABASE_URL set to ?schema=${schema})`);

      const droppedColumns: string[] = [];
      const plans = new Map<string, { columns: string[]; overriding: boolean }>();
      for (const table of restored) {
        const byName = new Map(target.tables.get(table.name)!.map((column) => [column.name, column]));
        for (const [column] of table.columns) if (!byName.has(column)) droppedColumns.push(`${table.name}.${column}`);
        const insertable = table.columns.map(([column]) => byName.get(column)).filter((column) => column !== undefined && !column.generated);
        plans.set(table.name, { columns: insertable.map((column) => column!.name), overriding: insertable.some((column) => column!.identityAlways) });
      }
      if (droppedColumns.length > 0 && !options.allowColumnDrift) {
        throw new Error(`The backup has columns the target lacks: ${droppedColumns.join(", ")}. Re-run with --allow-column-drift to drop them.`);
      }

      const links = preserve.size > 0 ? await preservedLinks(query, schema, new Set(names), preserve) : new Map<string, PreservedLink[]>();
      if (preserve.size > 0) {
        const inside = new Set(names);
        const outside = [...new Set(target.foreignKeys.filter(([child, parent]) => inside.has(parent) && !inside.has(child)).map(([child]) => child))].sort();
        if (outside.length > 0) throw new Error(`Restoring would empty ${outside.join(", ")}: they reference restored tables but are not restored themselves (kept as they are, or newer than the backup)`);
      }

      if (options.mode === "replace") {
        await query(`TRUNCATE TABLE ${names.map((name) => qualified(schema, name)).join(", ")} RESTART IDENTITY CASCADE`);
      } else {
        const filled: string[] = [];
        for (const name of names) {
          const [{ found }] = await query<{ found: boolean }>(`SELECT EXISTS (SELECT 1 FROM ${qualified(schema, name)}) AS found`);
          if (found) filled.push(name);
        }
        if (filled.length > 0) throw new Error(`Target tables are not empty: ${filled.join(", ")}. Use --replace to truncate them.`);
      }

      const detached: { column: string; rows: number }[] = [];
      // shortcut: a row missing two NOT NULL parents counts once per column; max is a floor, exact for one link.
      const skipped = new Map<string, number>();
      const selfReferencing = new Set(target.foreignKeys.filter(([child, parent]) => child === parent).map(([child]) => child));
      const { order, cyclic } = parentsFirst(names, target.foreignKeys);
      if (cyclic.length > 0) throw new Error(`Foreign keys form a cycle between ${cyclic.join(", ")}; this restore cannot order them`);

      for (const name of order) {
        const lines = data.get(name) ?? [];
        if (lines.length === 0) continue;
        const plan = plans.get(name)!;
        const list = plan.columns.map(ident).join(", ");
        const tableLinks = (links.get(name) ?? []).filter((link) => plan.columns.includes(link.column));
        const exists = (link: PreservedLink) => `EXISTS (SELECT 1 FROM ${qualified(schema, link.parent)} p WHERE p.${ident(link.parentColumn)} = r.${ident(link.column)})`;
        const select = plan.columns
          .map((column) => {
            const link = tableLinks.find((each) => each.column === column && !each.notNull);
            return link ? `CASE WHEN ${exists(link)} THEN r.${ident(column)} END` : `r.${ident(column)}`;
          })
          .join(", ");
        const required = tableLinks.filter((link) => link.notNull);
        const where = required.length > 0 ? ` WHERE ${required.map((link) => `(r.${ident(link.column)} IS NULL OR ${exists(link)})`).join(" AND ")}` : "";
        const source = `json_populate_recordset(NULL::${qualified(schema, name)}, $1::json) r`;
        const sql = `INSERT INTO ${qualified(schema, name)} (${list}) ${plan.overriding ? "OVERRIDING SYSTEM VALUE " : ""}SELECT ${select} FROM ${source}${where}`;
        // One count per link before inserting: what the restore changed is reported, never silent.
        if (tableLinks.length > 0) {
          const counts = tableLinks.map((link, index) => `count(*) FILTER (WHERE r.${ident(link.column)} IS NOT NULL AND NOT ${exists(link)})::int AS c${index}`).join(", ");
          const [row] = await query<Record<string, number>>(`SELECT ${counts} FROM ${source}`, [`[${lines.join(",")}]`]);
          tableLinks.forEach((link, index) => {
            const rows = row[`c${index}`];
            if (rows === 0) return;
            if (link.notNull) skipped.set(name, Math.max(skipped.get(name) ?? 0, rows));
            else detached.push({ column: `${name}.${link.column}`, rows });
          });
        }
        // A self-referencing table goes in one statement: its foreign key is
        // checked at the end of the statement, so row order does not matter.
        for (const part of selfReferencing.has(name) ? [lines] : chunks(lines)) {
          await query(sql, [`[${part.join(",")}]`]);
        }
      }

      let sequencesReset = 0;
      for (const name of order) {
        const sequences = await query<{ column_name: string; sequence: string | null }>(
          `SELECT a.attname::text AS column_name, pg_get_serial_sequence($1::text, a.attname) AS sequence
             FROM pg_attribute a
            WHERE a.attrelid = $1::text::regclass AND a.attnum > 0 AND NOT a.attisdropped`,
          [qualified(schema, name)]
        );
        for (const { column_name, sequence } of sequences) {
          if (!sequence) continue;
          await query(`SELECT setval($1::text, COALESCE((SELECT max(${ident(column_name)}) FROM ${qualified(schema, name)}), 0) + 1, false)`, [sequence]);
          sequencesReset += 1;
        }
      }

      const tables: { name: string; rows: number }[] = [];
      for (const table of restored) {
        const [{ count }] = await query<{ count: number }>(`SELECT count(*)::int AS count FROM ${qualified(schema, table.name)}`);
        const expected = table.rows - (skipped.get(table.name) ?? 0);
        if (count !== expected) throw new Error(`${table.name}: restored ${count} rows, expected ${expected}`);
        tables.push({ name: table.name, rows: count });
      }
      return { schema, tables, droppedColumns, sequencesReset, detached, skipped: [...skipped].map(([table, rows]) => ({ table, rows })) };
    },
    { snapshot: false, timeoutMs: options.timeoutMs ?? 600_000 }
  );
}

interface PreservedLink {
  column: string;
  parent: string;
  parentColumn: string;
  notNull: boolean;
}

/** Single-column foreign keys from restored tables to preserved ones, by child table. */
async function preservedLinks(query: Query, schema: string, restored: ReadonlySet<string>, preserve: ReadonlySet<string>): Promise<Map<string, PreservedLink[]>> {
  const rows = await query<{ child: string; column: string; parent: string; parent_column: string; not_null: boolean }>(
    `SELECT src.relname::text AS child, a.attname::text AS column, dst.relname::text AS parent, pa.attname::text AS parent_column, a.attnotnull AS not_null
       FROM pg_constraint k
       JOIN pg_class src ON src.oid = k.conrelid
       JOIN pg_namespace sn ON sn.oid = src.relnamespace
       JOIN pg_class dst ON dst.oid = k.confrelid
       JOIN pg_namespace dn ON dn.oid = dst.relnamespace
       JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = k.conkey[1]
       JOIN pg_attribute pa ON pa.attrelid = k.confrelid AND pa.attnum = k.confkey[1]
      WHERE k.contype = 'f' AND cardinality(k.conkey) = 1 AND sn.nspname = $1 AND dn.nspname = $1`,
    [schema]
  );
  const links = new Map<string, PreservedLink[]>();
  for (const row of rows) {
    if (!restored.has(row.child) || !preserve.has(row.parent)) continue;
    links.set(row.child, [...(links.get(row.child) ?? []), { column: row.column, parent: row.parent, parentColumn: row.parent_column, notNull: row.not_null }]);
  }
  return links;
}
