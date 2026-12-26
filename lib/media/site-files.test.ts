import assert from "node:assert/strict";
import { test } from "node:test";

import type { CloudinaryListedAsset } from "@sahan-sac/media-kit/cloudinary";

import { photoUrl, SITE_CLOUD, trackUrl } from "@/lib/image-loader.mjs";
import type { NewSiteFile } from "@/lib/data/media";

import { deleteMedia, updateMediaMetadata } from "./service";
import { siteFileRow, syncSiteFilesStep, type SiteSyncDeps, type SiteSyncStep } from "./site-files";
import { trashedFile } from "../trash/media-file";

const actor = { id: "u1", email: "owner@example.com", role: "SUPER_ADMIN" };
const listed = (over: Partial<CloudinaryListedAsset>): CloudinaryListedAsset => ({
  public_id: "site/works/ceylon-moss_2",
  format: "webp",
  bytes: 10,
  width: 1200,
  height: 800,
  secure_url: "https://res.cloudinary.com/x/image/upload/v17/site/works/ceylon-moss_2.webp",
  created_at: "2026-05-01T10:00:00Z",
  resource_type: "image",
  ...over,
});
const track = listed({ public_id: "site/aud/cts", format: "mp3", resource_type: "video", width: undefined, height: undefined });

const cloudinary = (id: string, cloudName: string) => ({ id, provider: "cloudinary", cloudName }) as never;

/** An in-memory library with the table's unique key, so repeats behave as they do in Postgres. */
function library(over: Partial<SiteSyncDeps> = {}) {
  const rows = new Map<string, NewSiteFile>();
  const audits: Array<{ action: string; after: unknown }> = [];
  let open = false;
  const pages: Record<string, { assets: CloudinaryListedAsset[]; nextCursor: string | null }> = {
    "image:": { assets: [listed({})], nextCursor: "p2" },
    "image:p2": { assets: [listed({ public_id: "site/me/sahan" })], nextCursor: null },
    "video:": { assets: [track], nextCursor: null },
  };
  const deps: SiteSyncDeps = {
    accounts: async () => [cloudinary("other", "elsewhere"), cloudinary("main", SITE_CLOUD)],
    holders: async () => [...new Set([...rows.values()].map((row) => row.accountId))],
    list: async (_account, step) => pages[`${step.type}:${step.cursor ?? ""}`],
    withTx: (async (work: (tx: unknown) => Promise<unknown>) => {
      open = true;
      try {
        return await work({
          media: {
            async registerSiteFiles(files: NewSiteFile[]) {
              const fresh = files.filter((file) => !rows.has(`${file.accountId}/${file.publicId}`));
              for (const file of fresh) rows.set(`${file.accountId}/${file.publicId}`, file);
              return fresh.length;
            },
          },
          audit: {
            async create(row: { action: string; after: unknown }) {
              assert.ok(open, "the audit row is written inside the transaction");
              audits.push(row);
            },
          },
        });
      } finally {
        open = false;
      }
    }) as never,
    ...over,
  };
  return { deps, rows, audits };
}

async function syncAll(deps: SiteSyncDeps) {
  let step: SiteSyncStep | null = { type: "image", cursor: null };
  let added = 0;
  let steps = 0;
  while (step) {
    const result = await syncSiteFilesStep(step, actor, deps);
    assert.ok(result.ok);
    added += result.added;
    step = result.next;
    steps += 1;
  }
  return { added, steps };
}

test("a site photo is registered at the address the site itself uses, with a readable title", () => {
  const row = siteFileRow(listed({}), "main");
  assert.ok(row);
  assert.equal(row.title, "Ceylon moss 2");
  assert.equal(row.kind, "IMAGE");
  assert.equal(row.folder, "site/works");
  assert.equal(row.alt, "");
  assert.equal(photoUrl(row.url, 480), photoUrl("/works/ceylon-moss_2.webp", 480));
  assert.match(photoUrl(row.url, 480), /w_768,/);
});

test("music in the video listing is audio, and a file outside site/ is ignored", () => {
  const row = siteFileRow(track, "main");
  assert.equal(row?.kind, "AUDIO");
  assert.equal(row?.url, trackUrl("/aud/cts.mp3"));
  assert.equal(row?.width, null);
  assert.equal(siteFileRow(listed({ public_id: "sahan/a" }), "main"), null);
});

test("a sync walks images then music, one listing page a step, and repeating it adds nothing", async () => {
  const { deps, rows, audits } = library();
  assert.deepEqual(await syncAll(deps), { added: 3, steps: 3 });
  assert.deepEqual([...rows.keys()].sort(), ["main/site/aud/cts", "main/site/me/sahan", "main/site/works/ceylon-moss_2"]);
  assert.equal(audits.length, 3);
  assert.deepEqual(await syncAll(deps), { added: 0, steps: 3 });
  assert.equal(rows.size, 3);
  assert.equal(audits.length, 3, "a step that changed nothing leaves no audit row");
});

test("a second account with the same cloud does not take the files over", async () => {
  const { deps, rows } = library();
  await syncAll(deps);
  const added = await syncAll({ ...deps, accounts: async () => [cloudinary("newer", SITE_CLOUD), cloudinary("main", SITE_CLOUD)] });
  assert.equal(added.added, 0);
  assert.equal(rows.size, 3);
});

test("no account with the site's cloud, and a service that does not answer, are told apart", async () => {
  const first: SiteSyncStep = { type: "image", cursor: null };
  assert.deepEqual(await syncSiteFilesStep(first, actor, library({ accounts: async () => [cloudinary("other", "elsewhere")] }).deps), { ok: false, error: "no_account" });
  const down = library({ list: async () => Promise.reject(new Error("down")) });
  assert.deepEqual(await syncSiteFilesStep(first, actor, down.deps), { ok: false, error: "unavailable" });
  assert.equal(down.rows.size, 0);
});

const siteAsset = { id: "m1", provider: "CLOUDINARY", accountId: "main", origin: "SITE", kind: "IMAGE", publicId: "site/works/a", url: "u", title: "A", alt: "", tags: [], folder: "site/works" };

test("a site file is refused by the delete service: no trash, no delete, no audit", async () => {
  const touched: string[] = [];
  const spy = (name: string) => async () => void touched.push(name);
  const tx = { media: { lockForUpdate: async () => {}, findWithUsages: async () => ({ ...siteAsset, usages: [] }), delete: spy("delete") }, trash: { put: spy("trash") }, audit: { create: spy("audit") } };
  const result = await deleteMedia("m1", actor, ((work: (tx: unknown) => unknown) => work(tx)) as never);
  assert.equal(result.ok, false);
  assert.match(result.error ?? "", /site/i);
  assert.deepEqual(touched, []);
});

test("purging a trashed site file never reaches its stored file", () => {
  assert.equal(trashedFile("MediaAsset", { asset: siteAsset }), null);
  assert.deepEqual(trashedFile("MediaAsset", { asset: { ...siteAsset, origin: "UPLOAD", publicId: "sahan/a" } }), { accountId: "main", publicId: "sahan/a", resourceType: "image" });
});

test("a site image may be saved without alt text; an uploaded one may not", async () => {
  const saved: unknown[] = [];
  const deps = (asset: object) => ({
    find: async () => asset as never,
    withTx: ((work: (tx: unknown) => unknown) => work({ media: { updateMetadata: async (_id: string, input: object) => (saved.push(input), { ...asset, ...input }) }, audit: { create: async () => {} } })) as never,
  });
  const input = { mediaId: "m1", alt: "", title: "New title" };
  assert.deepEqual(await updateMediaMetadata(input, actor, deps(siteAsset)), { ok: true });
  assert.equal((await updateMediaMetadata(input, actor, deps({ ...siteAsset, origin: "UPLOAD" }))).ok, false);
  assert.deepEqual(saved, [{ alt: "", title: "New title", tags: [] }]);
});

test("site files are not saved to an account that was removed meanwhile", async () => {
  const panel = { ...(cloudinary("main", SITE_CLOUD) as object), source: "panel" } as never;
  const order: string[] = [];
  const tx = { mediaAccounts: { hold: async () => (order.push("hold"), false) }, media: { registerSiteFiles: async () => order.push("write") } };
  const { deps } = library({ accounts: async () => [panel], withTx: ((work: (tx: unknown) => unknown) => work(tx)) as never });
  await assert.rejects(syncSiteFilesStep({ type: "image", cursor: null }, actor, deps), { name: "AccountGoneError" });
  assert.deepEqual(order, ["hold"]);
});
