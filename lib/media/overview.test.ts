import assert from "node:assert/strict";
import { test } from "node:test";

import type { MediaAccountHealthRow, MediaStatsRepo } from "@/lib/data/media-stats";

import { accountHealth, fileName, fileNote, formatBytes, loadMediaOverview, storageOverview } from "./overview";

const GB = 1_000_000_000;
const row = (over: Partial<MediaAccountHealthRow> = {}): MediaAccountHealthRow => ({
  id: "r2-main", name: "Main bucket", readOnly: false, storageCapBytes: 10 * GB, creditCap: null, creditsUsed: null,
  testedAt: null, testPassed: null, measuredAt: null, measuredBytes: null, ...over,
});
const stats = (over: Partial<MediaStatsRepo> = {}): MediaStatsRepo => ({
  storageGroups: async () => [{ accountId: "r2-main", kind: "VIDEO", files: 3, bytes: 9 * GB }],
  uploadsPerDay: async () => [{ day: "2026-12-25", uploads: 2 }, { day: "2026-12-26", uploads: 1 }],
  largest: async () => [],
  unused: async () => ({ total: 0, bytes: 0, files: [] }),
  imagesWithoutAlt: async () => ({ total: 0, bytes: 0, files: [] }),
  accounts: async () => [row()],
  ...over,
});

test("sizes are written in decimal units", () => {
  assert.deepEqual([0, 1, 999, 1000, 999_960, 1_234_567, 10 * GB].map(formatBytes), ["0 bytes", "1 byte", "999 bytes", "1 KB", "1 MB", "1.2 MB", "10 GB"]);
});

test("each storage bar says its size, files and share in words, largest first", () => {
  const overview = storageOverview(
    [
      { accountId: "r2-main", kind: "VIDEO", files: 1, bytes: 750_000 },
      { accountId: "r2-main", kind: "IMAGE", files: 2, bytes: 200_000 },
      { accountId: "old", kind: "IMAGE", files: 1, bytes: 49_000 },
      { accountId: null, kind: "IMAGE", files: 1, bytes: 1_000 },
    ],
    new Map([["r2-main", "Main bucket"]]),
  );
  assert.deepEqual([overview.files, overview.bytes], [5, 1_000_000]);
  assert.deepEqual(overview.byAccount.map((share) => `${share.name}: ${share.text}`), [
    "Main bucket: 950 KB in 3 files, 95% of the total",
    "old (no longer set up): 49 KB in 1 file, 5% of the total",
    "Stored with the site: 1 KB in 1 file, less than 1% of the total",
  ]);
  assert.deepEqual(overview.byKind.map((share) => `${share.name}: ${share.text}`), [
    "Videos: 750 KB in 1 file, 75% of the total",
    "Images: 250 KB in 4 files, 25% of the total",
  ]);
});

test("an account warns from 80% and is full at 95% of its cap, by the larger of recorded and measured", () => {
  const state = (recorded: number, over: Partial<MediaAccountHealthRow> = {}) => accountHealth([row(over)], [], new Map([["r2-main", recorded]]))[0]!;
  assert.equal(state(7.9 * GB).state, "ok");
  assert.equal(state(8 * GB).state, "warning");
  assert.equal(state(1 * GB, { measuredBytes: 9.5 * GB }).state, "full");
  assert.deepEqual(state(8 * GB).caps.map((cap) => cap.text), ["8 GB of the 10 GB storage cap, 80%"]);
  const credits = state(0, { storageCapBytes: null, creditCap: 25, creditsUsed: 21 });
  assert.equal(credits.state, "warning");
  assert.deepEqual(credits.caps.map((cap) => cap.text), ["21 of 25 credits, 84%"]);
  assert.equal(state(0, { creditCap: 25 }).creditsUnknown, true);
});

test("an unread recorded figure never makes an account look fine", () => {
  assert.equal(accountHealth([row()], [], null)[0]!.state, null);
  assert.deepEqual(accountHealth([row()], [], null)[0]!.caps, []);
  assert.equal(accountHealth([row({ measuredBytes: 9.9 * GB })], [], null)[0]!.state, "full");
});

test("Environment accounts follow the panel's, unless the panel holds the same id", () => {
  const accounts = accountHealth([row({ testPassed: false })], [{ id: "r2-main", capBytes: null, readOnly: false }, { id: "cloudinary", capBytes: 5 * GB, readOnly: true }], new Map());
  assert.deepEqual(accounts.map(({ id, name, source, readOnly, test: result }) => ({ id, name, source, readOnly, result })), [
    { id: "r2-main", name: "Main bucket", source: "panel", readOnly: false, result: "failed" },
    { id: "cloudinary", name: "cloudinary", source: "environment", readOnly: true, result: null },
  ]);
});

test("a listed file is named by its title, then by its file name, with its kind and place", () => {
  assert.equal(fileName({ id: "a", title: " ", publicId: "blog/2026/cover", url: "u" }), "cover");
  assert.equal(fileName({ id: "a", title: null, publicId: null, url: "/works/moss.webp" }), "moss.webp");
  assert.equal(fileNote({ kind: "AUDIO", accountId: "r2-main" }, { "r2-main": "Main bucket" }), "Audio · Main bucket");
  assert.equal(fileNote({ kind: "IMAGE", accountId: null }, {}), "Image · Stored with the site");
});

test("one part that cannot be read leaves the others standing", async () => {
  for (const [method, part, key] of [["storageGroups", "storage", "storage"], ["uploadsPerDay", "uploads", "uploads"], ["largest", "largest", "largest"], ["unused", "unused", "unused"], ["imagesWithoutAlt", "alt text", "withoutAlt"], ["accounts", "accounts", "accounts"]] as const) {
    const failed: string[] = [];
    const overview = await loadMediaOverview({ stats: stats({ [method]: async () => Promise.reject(new Error("down")) }), environment: async () => [], onUnreadable: (name) => failed.push(name) });
    assert.deepEqual(failed, [part]);
    for (const name of ["storage", "uploads", "largest", "unused", "withoutAlt", "accounts"] as const) assert.equal(overview[name] === null, name === key, `${name} when ${method} fails`);
  }
});

test("the parts agree: the upload total is the chart's, and files show their account's name", async () => {
  const overview = await loadMediaOverview({ stats: stats(), environment: async () => [], onUnreadable: assert.fail });
  assert.equal(overview.uploads!.total, 3);
  assert.deepEqual(overview.names, { "r2-main": "Main bucket" });
  assert.equal(overview.accounts![0]!.state, "warning");
  assert.equal(overview.storage!.byAccount[0]!.name, "Main bucket");
});

test("nothing beyond the safe fields reaches the page, even from a fuller row", async () => {
  const full = { ...row(), sealed: "SEALED", hints: { apiKey: "HINT" }, settings: { endpoint: "ENDPOINT" }, testFailedStep: "STEP", measurementState: "STATE" };
  const environment = { id: "env", capBytes: null, readOnly: false, apiSecret: "SECRET", endpoint: "ENDPOINT" };
  const overview = await loadMediaOverview({ stats: stats({ accounts: async () => [full] }), environment: async () => [environment], onUnreadable: assert.fail });
  assert.doesNotMatch(JSON.stringify(overview), /SEALED|HINT|ENDPOINT|STEP|STATE|SECRET/);
});
