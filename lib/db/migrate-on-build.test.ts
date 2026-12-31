import assert from "node:assert/strict";
import { test } from "node:test";

import { activeName, isOverQuota, pastFence, decide, directUrl, isLockTimeout, isUnreachable, targets } from "../../scripts/migrate-on-build.mjs";

test("migrates Vercel production builds only, unless the flag says otherwise", () => {
  assert.equal(decide({ VERCEL: "1", VERCEL_ENV: "production" }).run, true);
  assert.equal(decide({ VERCEL: "1", VERCEL_ENV: "preview" }).run, false);
  assert.equal(decide({}).run, false);
  assert.equal(decide({ MIGRATE_ON_BUILD: "true" }).run, true);
  assert.equal(decide({ MIGRATE_ON_BUILD: " On " }).run, true);
  assert.equal(decide({ MIGRATE_ON_BUILD: "false", VERCEL: "1", VERCEL_ENV: "production" }).run, false);
  assert.equal(decide({ MIGRATE_ON_BUILD: "maybe" }).run, false);
});

test("directUrl leaves the pooler and drops channel_binding", () => {
  const url = directUrl("postgresql://u:p@ep-x-pooler.us-east-1.aws.neon.tech/db?sslmode=require&channel_binding=require&schema=sahan");
  assert.equal(url, "postgresql://u:p@ep-x.us-east-1.aws.neon.tech/db?sslmode=require&schema=sahan");
});

test("targets: primary first, backup only when set, direct URLs win", () => {
  assert.deepEqual(targets({}), []);
  const both = targets({
    DATABASE_URL: "postgresql://u:p@ep-a-pooler.r.neon.tech/db",
    BACKUP_DATABASE_URL: "postgresql://u:p@ep-b-pooler.r.neon.tech/db",
  });
  assert.deepEqual(
    both.map((t: { name: string; url: string }) => [t.name, new URL(t.url).hostname]),
    [
      ["primary", "ep-a.r.neon.tech"],
      ["backup", "ep-b.r.neon.tech"],
    ]
  );
  const direct = targets({ DATABASE_URL: "postgresql://u:p@ep-a-pooler.r.neon.tech/db", DIRECT_DATABASE_URL: "postgresql://u:p@other/db" });
  assert.equal(direct[0].url, "postgresql://u:p@other/db");
  assert.deepEqual(targets({ DIRECT_DATABASE_URL: "postgresql://u:p@other/db", BACKUP_DIRECT_DATABASE_URL: "postgresql://u:p@b/db" }), []);
});

test("isLockTimeout spots Prisma's advisory lock failure", () => {
  assert.equal(isLockTimeout("Error: P1002 Timed out trying to acquire a postgres advisory lock"), true);
  assert.equal(isLockTimeout("P3009 migrate found failed migrations"), false);
});

test("isUnreachable spots Prisma's can't-reach-server failure", () => {
  assert.equal(isUnreachable("Error: P1001: Can't reach database server at `ep-x.neon.tech:5432`"), true);
  assert.equal(isUnreachable("Error: P1002 Timed out trying to acquire a postgres advisory lock"), false);
  assert.equal(isUnreachable("P3009 migrate found failed migrations"), false);
});

test("a migration gets past the standby's write fence, on both databases", () => {
  const url = pastFence("postgresql://u:p@ep-one.neon.tech/db?schema=sahan");
  assert.match(url, /options=-c%20sahan\.copy%3Don/);
  assert.equal(pastFence(url), url);
});

test("the active database comes from Redis, and is the primary when Redis cannot say", async () => {
  const env = { BACKUP_DATABASE_URL: "postgresql://x/y", UPSTASH_REDIS_REST_URL: "https://redis.test", UPSTASH_REDIS_REST_TOKEN: "t" };
  const answer = (result: unknown) => (async () => Response.json({ result })) as unknown as typeof fetch;
  assert.equal(await activeName(env, answer('{"active":"backup"}')), "backup");
  assert.equal(await activeName(env, answer(null)), "primary");
  assert.equal(await activeName(env, (() => Promise.reject(new Error("down"))) as unknown as typeof fetch), "primary");
  assert.equal(await activeName({}, answer('{"active":"backup"}')), "primary");
});

test("only a quota refusal counts as over quota", () => {
  assert.equal(isOverQuota("ERROR: Your project has exceeded the compute time quota."), true);
  assert.equal(isOverQuota("P3018 a migration failed to apply"), false);
});
