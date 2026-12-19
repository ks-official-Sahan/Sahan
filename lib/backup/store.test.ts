import assert from "node:assert/strict";
import { test } from "node:test";

import { storageAccountsFromEnv, type BucketAccount } from "@sahan-sac/media-kit/accounts";

import { backupsToPrune, deleteStoredBackups, listStoredBackups, objectKey, readManifest, type StoredBackup } from "./store";

// Synthetic R2 account; every request goes to the fake fetch below.
const { accounts } = storageAccountsFromEnv({
  MEDIA_ACCOUNT_1_ID: "r2-backups",
  MEDIA_ACCOUNT_1_PROVIDER: "r2",
  MEDIA_ACCOUNT_1_ACCOUNT_ID: "0123456789abcdef0123456789abcdef",
  MEDIA_ACCOUNT_1_BUCKET: "backups",
  MEDIA_ACCOUNT_1_ACCESS_KEY_ID: "key",
  MEDIA_ACCOUNT_1_SECRET_ACCESS_KEY: "secret",
  MEDIA_ACCOUNT_1_PUBLIC_URL: "https://backups.example.com",
});
const account = accounts[0] as BucketAccount;

const OLD = "20261101T020000Z-aaaaaa";
const NEW = "20261201T020000Z-bbbbbb";

const listing = (keys: Array<[string, number]>, next?: string) =>
  `<ListBucketResult>${keys.map(([key, size]) => `<Contents><Key>${key}</Key><Size>${size}</Size><LastModified>2026-12-01T00:00:00Z</LastModified></Contents>`).join("")}<IsTruncated>${next ? "true" : "false"}</IsTruncated>${next ? `<NextContinuationToken>${next}</NextContinuationToken>` : ""}</ListBucketResult>`;

test("listStoredBackups pages through the bucket, groups by id, newest first, and marks complete backups", async () => {
  const pages = [
    listing([[`db/${OLD}/manifest.json`, 10], [`db/${OLD}/users.ndjson.gz`, 90], [`db/not-a-backup/x`, 5]], "page-2"),
    listing([[`db/${NEW}/users.ndjson.gz`, 50], [`db/${NEW}`, 1]]),
  ];
  const tokens: Array<string | null> = [];
  const fakeFetch = (async (url: string) => {
    tokens.push(new URL(url).searchParams.get("continuation-token"));
    return new Response(pages.shift(), { status: 200 });
  }) as typeof fetch;

  const backups = await listStoredBackups(account, "db", fakeFetch);
  assert.deepEqual(tokens, [null, "page-2"]);
  assert.deepEqual(
    backups.map(({ id, complete, bytes, objects }) => ({ id, complete, bytes, objects })),
    [
      // NEW has no manifest (an interrupted run); the key without an object name is skipped.
      { id: NEW, complete: false, bytes: 50, objects: 1 },
      { id: OLD, complete: true, bytes: 100, objects: 2 },
    ]
  );
  assert.equal(backups[1].createdAt, "2026-11-01T02:00:00.000Z");
});

test("readManifest refuses an id that is not a backup id without a request", async () => {
  let called = false;
  const fakeFetch = (async () => {
    called = true;
    return new Response("{}");
  }) as typeof fetch;
  assert.equal(await readManifest(account, "db", "../../etc", fakeFetch), null);
  assert.equal(called, false);
});

test("readManifest returns null when the manifest is missing", async () => {
  const fakeFetch = (async () => new Response("", { status: 404 })) as typeof fetch;
  assert.equal(await readManifest(account, "db", OLD, fakeFetch), null);
});

test("deleteStoredBackups deletes every key, eight at a time, and counts them", async () => {
  const keys = Array.from({ length: 19 }, (_, index) => objectKey("db", OLD, `t${index}.gz`));
  let inFlight = 0;
  let peak = 0;
  const deleted: string[] = [];
  const fakeFetch = (async (url: string, init?: RequestInit) => {
    assert.equal(init?.method, "DELETE");
    inFlight += 1;
    peak = Math.max(peak, inFlight);
    await new Promise((resolve) => setImmediate(resolve));
    inFlight -= 1;
    const key = decodeURIComponent(new URL(url).pathname.split("/backups/")[1]);
    deleted.push(key);
    // 404 counts as deleted: the object is gone either way.
    return new Response(null, { status: key.endsWith("t3.gz") ? 404 : 204 });
  }) as typeof fetch;

  const backup = { id: OLD, createdAt: "", complete: true, bytes: 0, objects: keys.length, keys, safety: false };
  assert.equal(await deleteStoredBackups(account, [backup], fakeFetch), 19);
  assert.deepEqual(deleted.sort(), [...keys].sort());
  assert.ok(peak <= 8, `at most 8 deletes in flight, saw ${peak}`);
});

test("deleteStoredBackups surfaces a failed DELETE instead of reporting it as deleted", async () => {
  const fakeFetch = (async () => new Response("<Error><Code>AccessDenied</Code></Error>", { status: 403 })) as typeof fetch;
  const backup = { id: OLD, createdAt: "", complete: true, bytes: 0, objects: 1, keys: [objectKey("db", OLD, "manifest.json")], safety: false };
  await assert.rejects(deleteStoredBackups(account, [backup], fakeFetch), /DELETE on r2-backups failed with 403/);
});

test("backupsToPrune pins safety backups for 30 days, outside retention, and drops stale unfinished runs", () => {
  const now = Date.parse("2026-12-19T12:00:00Z");
  const day = 24 * 60 * 60 * 1000;
  const at = (daysAgo: number, suffix: string, extra: Partial<StoredBackup> = {}): StoredBackup => {
    const date = new Date(now - daysAgo * day);
    const id = `${date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z")}-${suffix}`;
    return { id, createdAt: date.toISOString(), complete: true, bytes: 1, objects: 1, keys: [], safety: false, ...extra };
  };
  const newest = at(0, "000001");
  const safety = at(10, "000002", { safety: true });
  const oldSafety = at(40, "000003", { safety: true });
  const regular = at(20, "000004");
  const crashed = at(2, "000005", { complete: false });
  const fresh = at(0.5, "000006", { complete: false });
  const retention = { daily: 1, weekly: 0, monthly: 0 };

  const doomed = backupsToPrune([newest, fresh, crashed, safety, regular, oldSafety], retention, now, day).map((backup) => backup.id);
  assert.deepEqual(doomed.sort(), [crashed.id, regular.id, oldSafety.id].sort());
  assert.ok(!doomed.includes(safety.id), "a safety backup inside its undo window is never pruned");
  assert.ok(!doomed.includes(newest.id), "the pinned safety copy does not take the newest's retention slot");
});
