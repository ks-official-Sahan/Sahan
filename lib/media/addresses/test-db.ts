import { readdirSync, readFileSync } from "node:fs";

import { PGlite } from "@electric-sql/pglite";
import type { Prisma } from "@prisma/client";

import type { DbClient } from "@/lib/data/prisma/client";

// For *.db.test.ts only: real Postgres in memory (PGlite), with the project's own
// migrations. DATABASE_URL is dropped, so no other database can be reached.
delete process.env.DATABASE_URL;

const MIGRATIONS = new URL("../../../prisma/migrations/", import.meta.url);
export const TIME = "2026-01-02T03:04:05.678";

export async function openTestDb(): Promise<PGlite> {
  const pg = new PGlite();
  await pg.exec(`CREATE SCHEMA sahan; SET search_path TO sahan;`);
  for (const name of readdirSync(MIGRATIONS).sort()) {
    if (!name.endsWith(".toml")) await pg.exec(readFileSync(new URL(`${name}/migration.sql`, MIGRATIONS), "utf8"));
  }
  // Fixtures name rows that are not there; the keys between tables are not under test.
  await pg.exec("SET session_replication_role = replica;");
  return pg;
}

/** The two raw calls of a Prisma client. `onQuery` counts them. */
export const clientOn = (on: Pick<PGlite, "query">, onQuery: () => void = () => undefined) =>
  ({
    $queryRaw: async (sql: Prisma.Sql) => (onQuery(), (await on.query(sql.text, sql.values)).rows),
    $executeRaw: async (sql: Prisma.Sql) => (onQuery(), (await on.query(sql.text, sql.values)).affectedRows ?? 0),
  }) as unknown as DbClient;

/** Inserts a row, filling every required column the caller left out with a plain value of its type. */
export async function insert(pg: PGlite, table: string, values: Record<string, unknown>) {
  const { rows } = await pg.query<{ name: string; type: string; udt: string }>(
    `SELECT column_name AS name, data_type AS type, udt_name AS udt FROM information_schema.columns
      WHERE table_schema = 'sahan' AND table_name = $1 AND is_nullable = 'NO' AND column_default IS NULL`,
    [table],
  );
  const row: Record<string, unknown> = {};
  for (const { name, type, udt } of rows) {
    row[name] = type === "jsonb" ? {} : type.startsWith("timestamp") ? TIME : type === "integer" ? 1 : type === "USER-DEFINED" ? (await pg.query<{ v: string }>(`SELECT (enum_range(NULL::"${udt}"))[1]::text AS v`)).rows[0].v : `${name}-${String(values.id ?? values.key)}`;
  }
  const all = Object.entries({ ...row, ...values });
  await pg.query(
    `INSERT INTO "${table}" (${all.map(([name]) => `"${name}"`).join(", ")}) VALUES (${all.map((_, i) => `$${i + 1}`).join(", ")})`,
    all.map(([, value]) => (value !== null && typeof value === "object" ? JSON.stringify(value) : value)),
  );
}
