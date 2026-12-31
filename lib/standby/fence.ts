import { ident, qualified, type Query } from "@/lib/backup/sql";
import { FENCED } from "@/lib/db/routing";

// The write fence: a trigger on every table that refuses changes. It is on
// the database that is not active, and on both for the length of a switch.
// Only a copy (allowWrites) and a migration (scripts/migrate-on-build.mjs)
// get past it, through a setting of their own connection.

const NAME = "standby_fence";
/** scripts/migrate-on-build.mjs sets the same name. */
const BYPASS = "sahan.copy";

const TABLES = `SELECT c.relname::text AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = $1 AND c.relkind IN ('r', 'p') ORDER BY c.relname`;

/** Lets the rest of this transaction write to a fenced database. */
export async function allowWrites(query: Query): Promise<void> {
  await query(`SELECT set_config('${BYPASS}', 'on', true)`);
}

/** Closes the schema for writing. Waits for the changes already running, then refuses the next ones. */
export async function closeForWrites(query: Query, schema: string): Promise<void> {
  // A long transaction makes this fail and be tried later, instead of making every visitor wait behind it.
  await query("SET LOCAL lock_timeout = '5s'");
  await query(`CREATE OR REPLACE FUNCTION ${qualified(schema, NAME)}() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF current_setting('${BYPASS}', true) = 'on' THEN RETURN NULL; END IF;
      RAISE EXCEPTION '${FENCED}';
    END $$`);
  // Migrations keep working on both databases, so their own table stays open.
  const tables = (await query<{ name: string }>(TABLES, [schema])).filter(({ name }) => name !== "_prisma_migrations");
  const statements = tables.map(
    ({ name }) =>
      `CREATE OR REPLACE TRIGGER ${ident(NAME)} BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON ${qualified(schema, name)} FOR EACH STATEMENT EXECUTE FUNCTION ${qualified(schema, NAME)}();`
  );
  if (statements.length > 0) await query(`DO $fence$ BEGIN ${statements.join("\n")} END $fence$`);
}

/** Opens the schema for writing: dropping the function drops its triggers. */
export async function openForWrites(query: Query, schema: string): Promise<void> {
  await query("SET LOCAL lock_timeout = '5s'");
  await query(`DROP FUNCTION IF EXISTS ${qualified(schema, NAME)}() CASCADE`);
}

export async function isClosed(query: Query, schema: string): Promise<boolean> {
  const [row] = await query<{ closed: boolean }>("SELECT to_regprocedure($1) IS NOT NULL AS closed", [`${qualified(schema, NAME)}()`]);
  return row.closed;
}
