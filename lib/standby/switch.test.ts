import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { PGlite } from "@electric-sql/pglite";

import type { BackupDb, Query } from "@/lib/backup/sql";
import { FIRST_STATE, type StandbyState } from "@/lib/db/active";

import { copyToStandby, recoverSwitch, type SwitchDeps, switchDatabase } from "./switch";

const DDL = `
  CREATE SCHEMA sahan; CREATE SCHEMA other;
  CREATE TABLE other.kept (id int PRIMARY KEY);
  INSERT INTO other.kept VALUES (7);
  CREATE TABLE sahan._prisma_migrations (migration_name text, finished_at timestamptz, rolled_back_at timestamptz);
  INSERT INTO sahan._prisma_migrations VALUES ('0001_init', now(), NULL);
  CREATE TABLE sahan.users (id text PRIMARY KEY, seen timestamptz, meta jsonb, tags text[] NOT NULL DEFAULT '{}', avatar bytea, score double precision);
  CREATE TABLE sahan.user_sessions (id text PRIMARY KEY, user_id text NOT NULL REFERENCES sahan.users(id) ON DELETE CASCADE);
  CREATE TABLE sahan.posts (id serial PRIMARY KEY, author_id text REFERENCES sahan.users(id), parent_id int REFERENCES sahan.posts(id), title text NOT NULL);
`;

const open: PGlite[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((pg) => pg.close()));
});

const dbOf = (pg: PGlite): BackupDb => ({
  transaction: (fn, { snapshot }) =>
    pg.transaction(async (tx) => {
      if (snapshot) await tx.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const query: Query = async <Row,>(text: string, params: unknown[] = []) => (await tx.query<Row>(text, params)).rows;
      return fn(query);
    }),
});

async function pair() {
  const primary = new PGlite();
  const backup = new PGlite();
  open.push(primary, backup);
  await Promise.all([primary.exec(DDL), backup.exec(DDL)]);
  await primary.exec(`
    INSERT INTO sahan.users VALUES ('u1', '2026-12-31 10:00:00.123456+05:30', '{"b":1,"a":[null,"x"]}', '{x,"y z"}', '\\xdeadbeef', 0.1), ('u2', NULL, NULL, '{}', NULL, NULL);
    INSERT INTO sahan.user_sessions VALUES ('s1', 'u1');
    INSERT INTO sahan.posts (author_id, parent_id, title) VALUES ('u1', NULL, 'root'), ('u2', 1, 'child "quoted" \\ line');
  `);
  const saved: StandbyState[] = [];
  let now = 1_000;
  const deps: SwitchDeps = { databases: { primary: dbOf(primary), backup: dbOf(backup) }, schema: "sahan", save: async (state) => void saved.push(state), now: () => (now += 1), timeoutMs: 20_000 };
  return { primary, backup, deps, saved };
}

const titles = async (pg: PGlite) => (await pg.query<{ title: string }>("SELECT title FROM sahan.posts ORDER BY id")).rows.map((row) => row.title);
const add = (pg: PGlite, title: string) => pg.query("INSERT INTO sahan.posts (title) VALUES ($1)", [title]);
const REFUSED = /standby database refuses writes/;

test("a copy matches exactly, sessions included, and the standby refuses other writes", async () => {
  const { primary, backup, deps } = await pair();
  const { state, copied } = await copyToStandby(FIRST_STATE, deps);
  assert.deepEqual([copied.tables, copied.rows, state.active, state.copy?.rows], [3, 5, "primary", 5]);
  const all = "SELECT json_agg(u ORDER BY id)::text AS j FROM sahan.users u";
  assert.deepEqual((await backup.query(all)).rows, (await primary.query(all)).rows);
  assert.equal((await backup.query("SELECT 1 FROM sahan.user_sessions")).rows.length, 1);
  await assert.rejects(add(backup, "lost"), REFUSED);
  await assert.rejects(backup.exec("TRUNCATE sahan.posts CASCADE"), REFUSED);
  await add(primary, "still open");
  // Again, over a standby that is already fenced.
  await copyToStandby(state, deps);
  assert.deepEqual(await titles(backup), await titles(primary));
});

test("a switch and the switch back keep every write, and leave other schemas alone", async () => {
  const { primary, backup, deps } = await pair();
  const there = (await switchDatabase(FIRST_STATE, deps)).state;
  assert.equal(there.active, "backup");
  await assert.rejects(add(primary, "lost"), REFUSED);
  await add(backup, "written on the standby");
  await backup.query("DELETE FROM sahan.posts WHERE id = 2");

  const back = (await switchDatabase(there, deps)).state;
  assert.equal(back.active, "primary");
  assert.deepEqual(await titles(primary), ["root", "written on the standby"]);
  await assert.rejects(add(backup, "lost"), REFUSED);
  await add(primary, "next");
  assert.equal((await primary.query<{ id: number }>("SELECT max(id) AS id FROM sahan.posts")).rows[0].id, 4, "ids go on after the copied rows");
  assert.equal((await primary.query("SELECT * FROM other.kept")).rows.length, 1);
});

test("a copy is refused, and the site keeps its database, when the migrations differ", async () => {
  const { primary, backup, deps, saved } = await pair();
  await backup.exec("DELETE FROM sahan._prisma_migrations; INSERT INTO sahan.posts (title) VALUES ('old')");
  await assert.rejects(switchDatabase(FIRST_STATE, deps), /different migrations/);
  await add(primary, "open again");
  assert.deepEqual(await titles(backup), ["old"], "the target is unchanged");
  assert.deepEqual(saved.at(-1), FIRST_STATE);
});

test("a copy is refused when another app's table refers to this schema", async () => {
  const { backup, deps } = await pair();
  await backup.exec("CREATE TABLE other.links (post_id int REFERENCES sahan.posts(id))");
  await assert.rejects(copyToStandby(FIRST_STATE, deps), /other\.links/);
});

test("a source that does not answer changes nothing", async () => {
  const { deps, saved } = await pair();
  deps.databases.primary = { transaction: () => Promise.reject(new Error("exceeded the compute time quota")) };
  await assert.rejects(switchDatabase(FIRST_STATE, deps), /quota/);
  assert.deepEqual(saved, []);
});

// A run can die after any write. Whatever it left, recovery ends with one open database that has every row.
for (const survives of [0, 1, 2, 3, 4, 5, 6, 7]) {
  test(`a switch that dies after ${survives} transactions is recovered`, async () => {
    const { primary, backup, deps, saved } = await pair();
    let left = survives;
    const dying = (db: BackupDb): BackupDb => ({ transaction: (fn, options) => (left-- > 0 ? db.transaction(fn, options) : new Promise(() => {})) });
    const dead: SwitchDeps = { ...deps, databases: { primary: dying(deps.databases.primary), backup: dying(deps.databases.backup) } };
    // The last case dies between the opened target and the saved state.
    if (survives === 7) dead.save = async (state) => (state.switching ? void saved.push(state) : new Promise(() => {}));
    void switchDatabase(FIRST_STATE, dead);
    await new Promise((resolve) => setTimeout(resolve, 700));

    const state = await recoverSwitch(saved.at(-1) ?? FIRST_STATE, deps);
    const [active, idle] = state.active === "primary" ? [primary, backup] : [backup, primary];
    assert.equal(state.switching, null);
    assert.equal(state.active, survives === 7 ? "backup" : "primary");
    assert.deepEqual((await titles(active)).length, 2);
    await add(active, "after the crash");
    if (survives >= 3) await assert.rejects(add(idle, "lost"), REFUSED);
  });
}
