import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { after, before, beforeEach, test } from "node:test";

import { PGlite } from "@electric-sql/pglite";
import type { Prisma } from "@prisma/client";

import type { DbClient } from "@/lib/data/prisma/client";

import { PLACES } from "./places";
import { type FileLocation, isAddressUsed, replaceAddress } from "./replace";

// Runs the SQL on PGlite (real Postgres, in memory) with the project's own
// migrations. DATABASE_URL is dropped, so no other database can be reached.
delete process.env.DATABASE_URL;

const MIGRATIONS = new URL("../../../prisma/migrations/", import.meta.url);
const CLOUD = "https://res.cloudinary.com/one/image/upload";
const OLD: FileLocation = { provider: "CLOUDINARY", accountId: "one", publicId: "sahan/old", url: `${CLOUD}/v1/sahan/old.png` };
const NEW: FileLocation = { provider: "R2", accountId: "two", publicId: "sahan/2026/12/aa.png", url: "https://media.example.com/sahan/2026/12/aa.png" };
const SIZED = `${CLOUD}/f_auto,w_480/v1/sahan/old.png`;
const LONGER = `${CLOUD}/v1/sahan/old.png2`;
const TIME = "2026-01-02T03:04:05.678";

let pg: PGlite;
let queries = 0;

const clientOn = (on: Pick<PGlite, "query">) =>
  ({
    $queryRaw: async (sql: Prisma.Sql) => (queries++, (await on.query(sql.text, sql.values)).rows),
    $executeRaw: async (sql: Prisma.Sql) => (queries++, (await on.query(sql.text, sql.values)).affectedRows ?? 0),
  }) as unknown as DbClient;

const replace = (from = OLD, to = NEW) => pg.transaction((tx) => replaceAddress(clientOn(tx as unknown as PGlite), from, to));
const used = (file = OLD) => isAddressUsed(clientOn(pg), file);

/** Inserts a row, filling every required column the caller left out with a plain value of its type. */
async function insert(table: string, values: Record<string, unknown>) {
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

const rowOf = async (table: string, id: string, key = "id") => (await pg.query<Record<string, any>>(`SELECT * FROM "${table}" WHERE "${key}" = $1`, [id])).rows[0];

before(async () => {
  pg = new PGlite();
  await pg.exec(`CREATE SCHEMA sahan; SET search_path TO sahan;`);
  for (const name of readdirSync(MIGRATIONS).sort()) {
    if (!name.endsWith(".toml")) await pg.exec(readFileSync(new URL(`${name}/migration.sql`, MIGRATIONS), "utf8"));
  }
  // Fixtures name rows that are not there; the keys between tables are not under test.
  await pg.exec("SET session_replication_role = replica;");
});
after(() => pg.close());
beforeEach(async () => {
  for (const { table } of PLACES) await pg.exec(`DELETE FROM "${table}"`);
  queries = 0;
});

const image = (src: string) => `<p>é <img src="${src}" alt="a &amp; b" /></p>`;
/** What a column of each kind holds, for one address. */
const holding = { text: (url: string) => `see ${url}.`, html: image, json: (url: string) => ({ src: url, list: [{ html: image(url) }], n: 1.5, none: null }) };

for (const place of PLACES) {
  for (const [column, kind] of Object.entries(place.columns)) {
    if (column === place.file?.url) continue;
    test(`${place.model}.${column}: the address is replaced, a longer one and other rows stay`, async () => {
      const key = place.key ?? "id";
      const old = holding[kind];
      await insert(place.table, { [key]: "exact", [column]: old(OLD.url) });
      await insert(place.table, { [key]: "sized", [column]: old(SIZED) });
      await insert(place.table, { [key]: "longer", [column]: old(LONGER) });
      const before = { exact: await rowOf(place.table, "exact", key), longer: await rowOf(place.table, "longer", key) };

      assert.equal(await used(), true);
      const changed = await replace();

      assert.deepEqual(changed.map(({ entity, id }) => [entity, id]), [[place.model, "exact"], [place.model, "sized"]]);
      assert.deepEqual(Object.keys(changed[0].refresh).sort(), [...(place.refresh ?? [])].sort());
      assert.deepEqual((await rowOf(place.table, "sized", key))[column], old(NEW.url));
      // Nothing else moved, updatedAt included: an open editor can still save.
      assert.deepEqual(await rowOf(place.table, "exact", key), { ...before.exact, [column]: old(NEW.url) });
      assert.deepEqual(await rowOf(place.table, "longer", key), before.longer);
      assert.equal(await used(), false);
    });
  }
}

test("a library file and a feedback avatar change account, id and address together", async () => {
  await insert("media_assets", { id: "m", provider: OLD.provider, accountId: OLD.accountId, publicId: OLD.publicId, url: OLD.url });
  // The same id in another account is another file.
  await insert("media_assets", { id: "other", provider: OLD.provider, accountId: "three", publicId: OLD.publicId, url: "https://res.cloudinary.com/three/image/upload/v1/sahan/old.png" });
  await insert("feedback", { id: "f", avatarAccountId: OLD.accountId, avatarPublicId: OLD.publicId, avatarUrl: OLD.url });
  await insert("posts", { id: "p", slug: "with-cover", status: "PUBLISHED", coverMediaId: "m" });

  const changed = await replace();

  assert.deepEqual(changed, [
    { entity: "Feedback", id: "f", refresh: {} },
    { entity: "MediaAsset", id: "m", refresh: {} },
    // Its row did not change, but its page shows the moved file.
    { entity: "Post", id: "p", refresh: { slug: "with-cover", status: "PUBLISHED" } },
  ]);
  const { provider, accountId, publicId, url } = await rowOf("media_assets", "m");
  assert.deepEqual({ provider, accountId, publicId, url }, NEW);
  assert.equal((await rowOf("media_assets", "other")).accountId, "three");
  const avatar = await rowOf("feedback", "f");
  assert.deepEqual([avatar.avatarAccountId, avatar.avatarPublicId, avatar.avatarUrl], [NEW.accountId, NEW.publicId, NEW.url]);
  assert.equal(await used(), false);
  assert.equal(await used(NEW), true);
});

test("trashed files point at the new account, so a purge deletes the right copy", async () => {
  const legacy = { ...OLD, accountId: "cloudinary" };
  const asset = { id: "m", provider: "CLOUDINARY", publicId: OLD.publicId, url: OLD.url, title: null, createdAt: TIME };
  await insert("trash_items", { id: "asset", entityType: "MediaAsset", entityId: "m", data: { asset } });
  await insert("trash_items", { id: "avatar", entityType: "Feedback", entityId: "f", data: { row: { name: "A", avatarAccountId: "cloudinary", avatarPublicId: OLD.publicId, avatarUrl: OLD.url } } });

  const changed = await replace(legacy);

  assert.deepEqual(changed.map(({ refresh }) => refresh), [{ entityType: "MediaAsset", entityId: "m" }, { entityType: "Feedback", entityId: "f" }]);
  assert.deepEqual((await rowOf("trash_items", "asset")).data, { asset: { ...asset, ...NEW } });
  assert.deepEqual((await rowOf("trash_items", "avatar")).data, { row: { name: "A", avatarAccountId: NEW.accountId, avatarPublicId: NEW.publicId, avatarUrl: NEW.url } });
});

test("HTML that is rendered is sanitized again when it changes, and the editor's copy keeps its marks", async () => {
  const unsafe = `<p onclick="x()">a<script>bad()</script><img src="${OLD.url}" alt="a" data-media-id="m"></p>`;
  const safe = `<p>a<img src="${NEW.url}" alt="a" /></p>`;
  const editor = unsafe.replace(OLD.url, NEW.url);
  await insert("posts", { id: "p", content: unsafe, contentHtml: unsafe });
  await insert("blog_writing_sections", { id: "s", html: unsafe });
  await insert("trash_items", { id: "t", data: { post: { content: unsafe, contentHtml: unsafe, revisions: [{ data: { content: unsafe } }] }, writing: { sections: [{ html: unsafe }] } } });

  await replace();

  const post = await rowOf("posts", "p");
  assert.deepEqual([post.content, post.contentHtml], [editor, safe]);
  assert.equal((await rowOf("blog_writing_sections", "s")).html, safe);
  assert.deepEqual((await rowOf("trash_items", "t")).data, { post: { content: editor, contentHtml: safe, revisions: [{ data: { content: editor } }] }, writing: { sections: [{ html: safe }] } });
});

test("the number of queries does not grow with the rows, and nothing to change is one query", async () => {
  await replace();
  assert.equal(queries, 1);
  for (let i = 0; i < 30; i++) await insert("projects", { id: `p${i}`, image: { src: OLD.url, mediaId: "m" } });
  queries = 0;
  assert.equal((await replace()).length, 30);
  assert.equal(queries, 3);
});

test("a move can be undone, and a rolled-back transaction changes nothing", async () => {
  await insert("projects", { id: "p", image: { src: OLD.url } });
  await assert.rejects(pg.transaction(async (tx) => {
    await replaceAddress(clientOn(tx as unknown as PGlite), OLD, NEW);
    throw new Error("later step failed");
  }));
  assert.equal((await rowOf("projects", "p")).image.src, OLD.url);
  await replace();
  await replace(NEW, OLD);
  assert.equal((await rowOf("projects", "p")).image.src, OLD.url);
});

test("an address is only ever a value: SQL in one is not run, and markup is refused", async () => {
  const odd = { ...OLD, publicId: "x');DROP TABLE posts;--", url: `${CLOUD}/v1/x');DROP;--.png` };
  assert.deepEqual(await replace(odd).catch(() => "refused"), "refused");
  assert.equal(await used({ ...OLD, publicId: "x');DROP TABLE posts;--" }), false);
  await assert.rejects(replace(OLD, { ...NEW, url: 'https://a.example/x.png"><script>' }), /address/);
  await assert.rejects(replace({ ...OLD, publicId: "" }), /public id/);
});
