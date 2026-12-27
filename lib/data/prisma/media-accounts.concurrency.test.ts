import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { after, before, beforeEach, test } from "node:test";

import { Prisma } from "@prisma/client";

import type { DbClient } from "./client";
import { mediaAccountRepo } from "./media-accounts";
import { mediaUploadChainRepo } from "./media-upload-chains";

// Removing a Media account while an upload to it is being saved (ticket #200), on real Postgres row
// locking. Runs only when STRICT_PG_URL names a throwaway local database, like ai-strict.concurrency.test.ts.

const URL_ = process.env.STRICT_PG_URL;
const skip = URL_ ? false : "STRICT_PG_URL not set";
const require = createRequire(new URL("../../../packages/auth-kit/package.json", import.meta.url));

type Pg = { query: (sql: string, values?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>>; rowCount: number | null }> };
let pool: Pg & { connect: () => Promise<Pg & { release: () => void }>; end: () => Promise<void> };

const client = (pg: Pg) => {
  const run = (strings: TemplateStringsArray, values: unknown[]) => {
    const sql = Prisma.sql(strings, ...values);
    return pg.query(sql.text, sql.values);
  };
  return {
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => (await run(strings, values)).rows,
    $executeRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => (await run(strings, values)).rowCount ?? 0,
  } as unknown as DbClient;
};

/** A transaction held open by the test, so two can overlap in a chosen order. */
async function begin() {
  const pg = await pool.connect();
  await pg.query("BEGIN");
  const end = (word: string) => async () => {
    await pg.query(word);
    pg.release();
  };
  return { pg, accounts: mediaAccountRepo(client(pg)), commit: end("COMMIT"), rollback: end("ROLLBACK") };
}

const migration = (name: string) => readFileSync(new URL(`../../../prisma/migrations/${name}/migration.sql`, import.meta.url), "utf8");
const createTable = (sql: string, name: string) => new RegExp(`CREATE TABLE "${name}" [\\s\\S]*?\\n\\);`).exec(sql)![0];

const account = (id: string) => pool.query(`INSERT INTO media_accounts (id, provider, name, settings, sealed, hints, "updatedAt") VALUES ($1, 'r2', $1, '{}', '{}', '{}', now())`, [id]);
const file = (pg: Pg, id: string, accountId: string, provider = "R2") =>
  pg.query(`INSERT INTO media_assets (id, provider, "accountId", url, "publicId", format, "sizeBytes", "updatedAt") VALUES ($1, $2, $3, 'u', $1, 'png', 1, now())`, [id, provider, accountId]);
const trash = (id: string, entityType: string, data: unknown) => pool.query(`INSERT INTO trash_items (id, "entityType", "entityId", label, data) VALUES ($1, $2, $1, 'x', $3)`, [id, entityType, JSON.stringify(data)]);
const accountIds = async () => (await pool.query("SELECT id FROM media_accounts ORDER BY id")).rows.map((row) => row.id);
/** Long enough for a statement that is not blocked to finish. */
const blocked = (work: Promise<unknown>) => Promise.race([work.then(() => false), new Promise<boolean>((resolve) => setTimeout(resolve, 150, true))]);

before(async () => {
  if (!URL_) return;
  const { Pool } = require("pg") as { Pool: new (config: { connectionString: string; max: number; options: string }) => typeof pool };
  pool = new Pool({ connectionString: URL_, max: 10, options: "-c search_path=sahan" });
  await pool.query('CREATE SCHEMA IF NOT EXISTS "sahan"').catch(() => undefined);
  await pool.query(`DROP TABLE IF EXISTS media_assets, trash_items, feedback, media_accounts, media_upload_chains, media_move_items, media_moves`);
  await pool.query(`DROP TYPE IF EXISTS "MediaKind", "MediaProvider", "FeedbackStatus"`);
  await pool.query(`CREATE TYPE "MediaKind" AS ENUM ('IMAGE'); CREATE TYPE "MediaProvider" AS ENUM ('CLOUDINARY', 'LOCAL', 'S3', 'R2'); CREATE TYPE "FeedbackStatus" AS ENUM ('PENDING')`);
  const init = migration("0_init");
  const accounts = migration("20261226120000_media_accounts");
  const moves = migration("20261227120000_media_moves");
  const tables = [createTable(init, "media_assets"), createTable(init, "trash_items"), createTable(migration("20261219160000_feedback"), "feedback"), createTable(accounts, "media_accounts"), createTable(accounts, "media_upload_chains"), createTable(moves, "media_moves"), createTable(moves, "media_move_items")];
  for (const table of tables) await pool.query(table);
});

beforeEach(async () => {
  if (URL_) await pool.query("TRUNCATE media_assets, trash_items, feedback, media_accounts, media_upload_chains");
});

after(async () => {
  if (URL_) await pool.end();
});

test("an account's files, trashed files and avatars are counted, and nothing else", { skip }, async () => {
  await file(pool, "m1", "a");
  await file(pool, "m2", "b");
  await file(pool, "local", "a", "LOCAL");
  await trash("t1", "MediaAsset", { asset: { provider: "R2", accountId: "a", publicId: "x" } });
  await trash("t2", "MediaAsset", { asset: { provider: "CLOUDINARY", publicId: "from before accounts existed" } });
  await trash("t3", "Feedback", { row: { avatarAccountId: "a", avatarPublicId: "x" } });
  await trash("t4", "MediaAsset", { asset: { provider: "LOCAL", accountId: "a" } });
  await trash("t5", "Post", { post: { title: "a" } });
  await pool.query(`INSERT INTO feedback (id, name, email, message, "avatarAccountId", "updatedAt") VALUES ('f1', 'n', 'e', 'm', 'a', now()), ('f2', 'n', 'e', 'm', NULL, now())`);
  const repo = mediaAccountRepo(client(pool));
  assert.deepEqual(await repo.filesOf("a"), { files: 1, trashed: 2, avatars: 1, moving: 0 });
  assert.deepEqual(await repo.filesOf("cloudinary"), { files: 0, trashed: 1, avatars: 0, moving: 0 });
  assert.deepEqual(await repo.filesOf("none"), { files: 0, trashed: 0, avatars: 0, moving: 0 });
});

test("an upload being saved holds its account: the removal waits, then counts the new file", { skip }, async () => {
  await account("a");
  const upload = await begin();
  assert.equal(await upload.accounts.hold("a"), true);
  const removal = await begin();
  const locked = removal.accounts.lock("a");
  assert.equal(await blocked(locked), true);
  await file(upload.pg, "m1", "a");
  await upload.commit();
  assert.equal(await locked, true);
  assert.deepEqual(await removal.accounts.filesOf("a"), { files: 1, trashed: 0, avatars: 0, moving: 0 });
  await removal.rollback();
});

test("an upload saved while its account is being removed waits, then learns that the account is gone", { skip }, async () => {
  await account("a");
  const removal = await begin();
  assert.equal(await removal.accounts.lock("a"), true);
  const upload = await begin();
  const held = upload.accounts.hold("a");
  assert.equal(await blocked(held), true);
  await removal.pg.query("DELETE FROM media_accounts WHERE id = 'a'");
  await removal.commit();
  assert.equal(await held, false);
  await upload.rollback();
});

test("uploads do not wait for each other, or for an account being edited", { skip }, async () => {
  await account("a");
  const [first, second, edit] = [await begin(), await begin(), await begin()];
  await edit.pg.query("UPDATE media_accounts SET name = 'new' WHERE id = 'a'");
  assert.deepEqual([await first.accounts.hold("a"), await second.accounts.hold("a")], [true, true]);
  await Promise.all([first.commit(), second.commit(), edit.commit()]);
});

test("an Upload chain being saved never names an account that is being removed", { skip }, async () => {
  await account("a");
  await account("b");
  const removal = await begin();
  await removal.accounts.lock("a");
  const save = await begin();
  const ids = save.accounts.holdAll();
  assert.equal(await blocked(ids), true);
  await removal.pg.query("DELETE FROM media_accounts WHERE id = 'a'");
  await removal.commit();
  assert.deepEqual(await ids, ["b"]);
  await save.commit();
});

test("forty uploads against one removal: never a file without its account", { skip }, async () => {
  for (let round = 0; round < 10; round += 1) {
    await pool.query("TRUNCATE media_assets, media_accounts");
    await account("a");
    const upload = async (id: number) => {
      const tx = await begin();
      if (await tx.accounts.hold("a")) await file(tx.pg, `m${id}`, "a");
      await tx.commit();
    };
    const remove = async () => {
      const tx = await begin();
      await tx.accounts.lock("a");
      if ((await tx.accounts.filesOf("a")).files === 0) await tx.pg.query("DELETE FROM media_accounts WHERE id = 'a'");
      await tx.commit();
    };
    await Promise.all([upload(1), upload(2), remove(), upload(3), upload(4)]);
    const files = (await pool.query("SELECT id FROM media_assets")).rows.length;
    assert.deepEqual(await accountIds(), files > 0 ? ["a"] : []);
  }
});

test("an account leaves every chain; a chain left empty is dropped, so its type follows the Main upload chain", { skip }, async () => {
  await pool.query(`INSERT INTO media_upload_chains (type, "accountIds", "updatedAt") VALUES ('main', '{b,a,c}', now()), ('video', '{a}', now()), ('image', '{b}', now())`);
  await mediaUploadChainRepo(client(pool)).dropAccount("a", "u-1");
  const { rows } = await pool.query(`SELECT type, "accountIds" AS ids, "updatedById" AS who FROM media_upload_chains ORDER BY type`);
  assert.deepEqual(rows, [
    { type: "image", ids: ["b"], who: null },
    { type: "main", ids: ["b", "c"], who: "u-1" },
  ]);
});
