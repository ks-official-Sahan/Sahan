import assert from "node:assert/strict";
import { test } from "node:test";

import { PGlite } from "@electric-sql/pglite";

import type { DbClient } from "./client";
import { postRepo } from "./posts";
import { table } from "./raw";

// Runs the search on PGlite (real Postgres), so the SQL is executed, not only built.
test("searchPublished finds public posts only, best match first", async () => {
  const target = table("posts").strings[0]!;
  const pg = new PGlite();
  // A session far from UTC: publishAt is stored in UTC without a zone.
  await pg.exec(`SET TIME ZONE 'Asia/Colombo'; CREATE SCHEMA IF NOT EXISTS ${target.split(".")[0]};
    CREATE TABLE ${target} ("id" text, "title" text, "topic" text, "tags" text[], "contentText" text, "status" text, "publishAt" timestamp(3), "noindex" boolean)`);
  const minutes = (count: number) => new Date(Date.now() + count * 60_000).toISOString().replace("Z", "");
  const add = (id: string, title: string, contentText: string, status = "PUBLISHED", publishAt: string | null = null, noindex = false) =>
    pg.query(`INSERT INTO ${target} VALUES ($1, $2, 'Web', '{}', $3, $4, $5::text::timestamp, $6)`, [id, title, contentText, status, publishAt, noindex]);
  await add("body", "Notes", "one word on caching");
  await add("title", "Caching at the edge", "caching and more caching");
  await add("other", "Garden", "flowers");
  await add("draft", "Caching draft", "caching", "DRAFT");
  await add("hidden", "Caching hidden", "caching", "PUBLISHED", null, true);
  await add("later", "Caching later", "caching", "SCHEDULED", minutes(60));
  await add("due", "Due", "caching", "SCHEDULED", minutes(-60));
  await add("self", "Caching self", "caching");

  let where: object = {};
  const client = {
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
    post: {
      findMany: async (args: { where: { id: { in: string[] } } }) => {
        where = args.where;
        return [...args.where.id.in].sort().map((id) => ({ id }));
      },
    },
  } as unknown as DbClient;

  const found = await postRepo(client).searchPublished(["caching", "layers"], 8, "self");
  assert.equal(found[0]!.id, "title");
  assert.deepEqual(found.map((row) => row.id).sort(), ["body", "due", "title"]);
  assert.ok("OR" in where, "the read that returns rows applies the public rule too");
  assert.deepEqual(await postRepo(client).searchPublished([], 8), []);
});
