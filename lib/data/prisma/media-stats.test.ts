import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, test } from "node:test";

import { PGlite } from "@electric-sql/pglite";

import type { DbClient } from "./client";
import { mediaStatsRepo } from "./media-stats";
import { table } from "./raw";

// Runs every query on PGlite (real Postgres) with the real migrations' tables.

const schema = table("media_assets").strings[0]!.split(".")[0]!;
const pg = new PGlite();
const repo = mediaStatsRepo({
  $queryRaw: async (strings: readonly string[], ...values: unknown[]) => {
    // As Prisma does: a nested fragment is inlined, a value becomes $n.
    const params: unknown[] = [];
    const text = strings.reduce((sql, part, index) => {
      const value = values[index - 1];
      const fragment = value && typeof value === "object" && "strings" in value ? (value.strings as string[])[0] : `$${params.push(value)}`;
      return sql + fragment + part;
    });
    return (await pg.query(text, params)).rows;
  },
} as unknown as DbClient);

before(async () => {
  // A session far from UTC: createdAt is stored in UTC without a zone.
  await pg.exec(`SET TIME ZONE 'Asia/Colombo'; CREATE SCHEMA IF NOT EXISTS ${schema}; SET search_path TO ${schema}`);
  for (const name of ["0_init", "20261226120000_media_accounts"]) {
    await pg.exec(readFileSync(new URL(`../../../prisma/migrations/${name}/migration.sql`, import.meta.url), "utf8"));
  }
  // The queries must name their tables in full.
  await pg.exec("SET search_path TO pg_catalog");
});
after(() => pg.close());
beforeEach(() => pg.exec(`TRUNCATE ${schema}."media_assets", ${schema}."media_accounts", ${schema}."trash_items", ${schema}."posts", ${schema}."projects" CASCADE`));

async function insert(name: string, row: Record<string, unknown>) {
  const columns = Object.keys(row);
  await pg.query(`INSERT INTO ${schema}."${name}" (${columns.map((column) => `"${column}"`).join(", ")}) VALUES (${columns.map((_, index) => `$${index + 1}`).join(", ")})`, Object.values(row));
}
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().replace("Z", "");
const asset = (id: string, over: Record<string, unknown> = {}) =>
  insert("media_assets", { id, publicId: id, url: `https://cdn.test/${id}`, format: "webp", sizeBytes: 100, alt: "A photo", updatedAt: daysAgo(0), createdAt: daysAgo(0), ...over });
const use = (mediaId: string) => insert("media_usages", { id: `use-${mediaId}`, mediaId, entityType: "Post", entityId: "p", field: "body" });
const ids = (rows: Array<{ id: string }>) => rows.map((row) => row.id);

test("an empty library gives zeros and empty lists, not errors", async () => {
  assert.deepEqual(await repo.storageGroups(), []);
  assert.deepEqual(await repo.largest(5), []);
  assert.deepEqual(await repo.unused(5), { total: 0, bytes: 0, files: [] });
  assert.deepEqual(await repo.imagesWithoutAlt(5), { total: 0, bytes: 0, files: [] });
  assert.deepEqual(await repo.accounts(), []);
  const days = await repo.uploadsPerDay(30);
  assert.equal(days.length, 30);
  assert.ok(days.every((day) => day.uploads === 0));
});

test("storage is grouped by account and kind, past 32 bits, with files shipped in the site on no account", async () => {
  for (const id of ["v1", "v2", "v3"]) await asset(id, { accountId: "r2-main", kind: "VIDEO", provider: "R2", sizeBytes: 1_500_000_000 });
  await asset("i1", { sizeBytes: 40 });
  await asset("song", { kind: "AUDIO", origin: "SITE", sizeBytes: 60 });
  await asset("local", { provider: "LOCAL", publicId: null, sizeBytes: 7 });
  const groups = await repo.storageGroups();
  const key = (group: { accountId: string | null; kind: string }) => `${group.accountId}/${group.kind}`;
  assert.deepEqual(
    groups.sort((a, b) => key(a).localeCompare(key(b))),
    [
      { accountId: "cloudinary", kind: "AUDIO", files: 1, bytes: 60 },
      { accountId: "cloudinary", kind: "IMAGE", files: 1, bytes: 40 },
      { accountId: null, kind: "IMAGE", files: 1, bytes: 7 },
      { accountId: "r2-main", kind: "VIDEO", files: 3, bytes: 4_500_000_000 },
    ].sort((a, b) => key(a).localeCompare(key(b))),
  );
});

test("a file in the trash is in no figure and no list", async () => {
  await asset("kept", { alt: null, sizeBytes: 5 });
  // What the library does when a file is deleted: a snapshot in the trash, and no media row.
  await insert("trash_items", { id: "t", entityType: "MediaAsset", entityId: "gone", label: "gone", data: JSON.stringify({ asset: { id: "gone", sizeBytes: 900, alt: null } }) });
  assert.deepEqual(await repo.storageGroups(), [{ accountId: "cloudinary", kind: "IMAGE", files: 1, bytes: 5 }]);
  assert.deepEqual(ids(await repo.largest(5)), ["kept"]);
  assert.deepEqual(ids((await repo.unused(5)).files), ["kept"]);
  assert.deepEqual(ids((await repo.imagesWithoutAlt(5)).files), ["kept"]);
  assert.equal((await repo.uploadsPerDay(30)).at(-1)!.uploads, 1);
});

test("uploads are counted per UTC day inside the window, without the site's own files", async () => {
  await asset("today");
  await asset("site", { origin: "SITE" });
  await asset("three-1", { createdAt: daysAgo(3) });
  await asset("three-2", { createdAt: daysAgo(3) });
  await asset("old", { createdAt: daysAgo(7) });
  // Either side of midnight UTC, which Colombo puts on one day.
  const midnight = `${daysAgo(5).slice(0, 10)}T00:00:00`;
  await asset("after-midnight", { createdAt: midnight });
  await asset("before-midnight", { createdAt: `${daysAgo(6).slice(0, 10)}T23:59:59` });
  const days = await repo.uploadsPerDay(7);
  assert.deepEqual(days.map((day) => day.uploads), [1, 1, 0, 2, 0, 0, 1]);
  assert.equal(days.at(-1)!.day, new Date().toISOString().slice(0, 10));
});

test("the largest files come first, and only as many as asked for", async () => {
  await asset("small", { sizeBytes: 1 });
  await asset("big", { sizeBytes: 300, title: "Big", provider: "S3", accountId: "s3-1" });
  await asset("site-song", { sizeBytes: 200, kind: "AUDIO", origin: "SITE" });
  assert.deepEqual(await repo.largest(2), [
    { id: "big", title: "Big", publicId: "big", url: "https://cdn.test/big", kind: "IMAGE", accountId: "s3-1", sizeBytes: 300 },
    { id: "site-song", title: null, publicId: "site-song", url: "https://cdn.test/site-song", kind: "AUDIO", accountId: "cloudinary", sizeBytes: 200 },
  ]);
});

test("unused leaves out used files, the site's own files and covers saved before uses were recorded", async () => {
  await asset("used");
  await use("used");
  await asset("site", { origin: "SITE" });
  await asset("cover");
  await asset("project-image");
  await insert("posts", { id: "post", slug: "post", title: "Post", excerpt: "", topic: "Web", content: "[]", contentHtml: "", contentText: "", coverMediaId: "cover", updatedAt: daysAgo(0) });
  await insert("projects", { id: "project", slug: "project", title: "P", tagline: "", description: "", role: "", category: "", status: "", year: 2026, image: JSON.stringify({ src: "x", mediaId: "project-image" }), updatedAt: daysAgo(0) });
  await asset("idle-small", { sizeBytes: 10 });
  await asset("idle-big", { sizeBytes: 90 });
  await asset("idle-pdf", { sizeBytes: 50, kind: "DOCUMENT" });
  const unused = await repo.unused(2);
  assert.deepEqual(ids(unused.files), ["idle-big", "idle-pdf"]);
  assert.equal(unused.total, 3, "the total covers the files past the limit");
  assert.equal(unused.bytes, 150);
});

test("images without alt text counts blank text, and only uploaded images", async () => {
  await asset("fine");
  await asset("none", { alt: null, createdAt: daysAgo(2) });
  await asset("blank", { alt: "  ", createdAt: daysAgo(1) });
  await asset("pdf", { alt: null, kind: "DOCUMENT" });
  await asset("site", { alt: null, origin: "SITE" });
  const missing = await repo.imagesWithoutAlt(5);
  assert.deepEqual(ids(missing.files), ["blank", "none"]);
  assert.equal(missing.total, 2);
});

test("account health reads safe fields only, and credits only when the service gave a number", async () => {
  const account = { provider: "cloudinary", settings: JSON.stringify({ cloudName: "secret-cloud" }), sealed: "sealed-text", hints: JSON.stringify({ apiKey: "1234" }), testFailedStep: "write", updatedAt: daysAgo(0) };
  await insert("media_accounts", { ...account, id: "one", name: "Main", readOnly: true, storageCapBytes: 10_000_000_000, creditCap: 25, testedAt: daysAgo(1), testPassed: true, measuredAt: daysAgo(0), measuredBytes: 9_000_000_000, measurement: JSON.stringify({ cloudinary: { credits: { used: 21.5, limit: 25 } } }), createdAt: daysAgo(2) });
  await insert("media_accounts", { ...account, id: "two", name: "Second", measurement: JSON.stringify({ cloudinary: { credits: { used: null } } }), createdAt: daysAgo(1) });
  const [one, two] = await repo.accounts();
  assert.ok(one!.testedAt instanceof Date && one!.measuredAt instanceof Date);
  assert.deepEqual({ ...one, testedAt: null, measuredAt: null }, { id: "one", name: "Main", readOnly: true, storageCapBytes: 10_000_000_000, creditCap: 25, creditsUsed: 21.5, testedAt: null, testPassed: true, measuredAt: null, measuredBytes: 9_000_000_000 });
  assert.deepEqual(two, { id: "two", name: "Second", readOnly: false, storageCapBytes: null, creditCap: null, creditsUsed: null, testedAt: null, testPassed: null, measuredAt: null, measuredBytes: null });
});
