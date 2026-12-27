import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";

import type { PGlite } from "@electric-sql/pglite";
import { StorageError } from "@sahan-sac/media-kit/storage";

import type { MovableFile } from "@/lib/data/media-moves";
import { isAddressUsed, replaceAddress } from "@/lib/data/prisma/media-addresses";
import { mediaMoveRepo } from "@/lib/data/prisma/media-moves";

import { PLACES } from "../addresses/places";
import { clientOn, insert, openTestDb } from "../addresses/test-db";
import { AccountGoneError } from "../hold";
import type { MediaAccount } from "../registry";
import type { MoveFiles } from "./copy";
import { cleanUp, KEEP_MS, runMove, undoItem, type MoveDeps } from "./core";

// The whole move on a real Postgres, with fake accounts that keep files in a map.

const CLOUD = "https://res.cloudinary.com/one/image/upload/v1";
const ONE = { id: "one", provider: "cloudinary", cloudName: "one", source: "panel" } as unknown as MediaAccount;
const TWO = { id: "two", provider: "r2", source: "panel" } as unknown as MediaAccount;
const DAY = 86_400_000;
const ACTOR = { id: "u1", email: "a@example.com", role: "developer" };
const sha = (text: string) => createHash("sha256").update(text).digest("hex");

let pg: PGlite;
before(async () => {
  pg = await openTestDb();
});
after(() => pg.close());

let clock = 0;
let stored: Map<string, string>;
let audits: string[];
let problems: unknown[];
let faults: Partial<{ copy: () => void; read: () => void; remove: () => boolean; replace: () => void; hold: () => void; target: () => { refused: string } | null; resting: boolean }>;

const repo = () => mediaMoveRepo(clientOn(pg));

const files: MoveFiles = {
  async copy(from, to) {
    faults.copy?.();
    const body = stored.get(`${from.account.id}/${from.publicId}`);
    if (body === undefined) return null;
    stored.set(`${to.account.id}/${to.publicId}`, body);
    return { bytes: body.length, sha256: sha(body), publicId: to.publicId, url: to.account.id === "one" ? `${CLOUD}/${to.publicId}.${to.format}` : `https://two.example.com/${to.publicId}` };
  },
  async read(file) {
    faults.read?.();
    const body = stored.get(`${file.account.id}/${file.publicId}`);
    return body === undefined ? null : { bytes: body.length, sha256: sha(body) };
  },
  async remove(file) {
    if (faults.remove && !faults.remove()) return false;
    stored.delete(`${file.account.id}/${file.publicId}`);
    return true;
  },
};

const deps = (): MoveDeps => ({
  moves: repo(),
  transaction: (fn) =>
    pg.transaction((tx) => {
      const client = clientOn(tx as unknown as PGlite);
      return fn({
        moves: mediaMoveRepo(client),
        hold: async () => faults.hold?.(),
        replace: async (from, to) => (faults.replace?.(), replaceAddress(client, from, to)),
        isUsed: (file) => isAddressUsed(client, file),
        audit: async (event) => void audits.push(`${event.action} ${event.entityId}`),
      });
    }) as ReturnType<typeof fn>,
  files,
  account: async (id) => [ONE, TWO].find((account) => account.id === id) ?? null,
  target: async (id) => faults.target?.() ?? { account: id === "one" ? ONE : TWO },
  providerOf: (account) => (account.provider === "cloudinary" ? "CLOUDINARY" : "R2"),
  markFull: async () => undefined,
  refresh: async () => undefined,
  resting: async () => faults.resting ?? false,
  now: () => clock,
  onProblem: (info) => void problems.push(info),
});

/** A library file on account one, used by a post of the same id. */
async function addFile(id: string, over: Record<string, unknown> = {}) {
  const url = `${CLOUD}/sahan/${id}.png`;
  await insert(pg, "media_assets", { id, provider: "CLOUDINARY", accountId: "one", publicId: `sahan/${id}`, url, format: "png", folder: "sahan", kind: "IMAGE", origin: "UPLOAD", sizeBytes: 5, ...over });
  await insert(pg, "posts", { id: `post-${id}`, slug: `post-${id}`, contentHtml: `<p><img src="${url}" alt="x" /></p>` });
  stored.set(`one/sahan/${id}`, `body-${id}`);
}

async function start(pick: (file: MovableFile) => boolean = () => true, id = "m1") {
  await repo().create({ id, fromAccountId: "one", toAccountId: "two", createdById: "u1" });
  return repo().addItems(id, (await repo().filesOn("one")).filter(pick));
}

/** Runs a move to its end, as the delayed messages do. */
async function finishMove() {
  for (let turn = 0; turn < 5; turn++) {
    if ((await runMove("m1", deps())) !== "waiting") return;
    clock += 120_000;
  }
  assert.fail("the move never ended");
}

const item = async (entityId = "a") => (await pg.query<Record<string, any>>(`SELECT * FROM media_move_items WHERE "entityId" = $1 ORDER BY "createdAt" DESC LIMIT 1`, [entityId])).rows[0];
const asset = async (id = "a") => (await pg.query<Record<string, any>>(`SELECT * FROM media_assets WHERE id = $1`, [id])).rows[0];
const html = async (id = "a") => (await pg.query<{ contentHtml: string }>(`SELECT "contentHtml" FROM posts WHERE id = $1`, [`post-${id}`])).rows[0].contentHtml;
const onTwo = () => [...stored.keys()].filter((key) => key.startsWith("two/"));

beforeEach(async () => {
  for (const { table } of PLACES) await pg.exec(`DELETE FROM "${table}"`);
  await pg.exec("DELETE FROM media_move_items; DELETE FROM media_moves;");
  clock = Date.now();
  stored = new Map();
  audits = [];
  problems = [];
  faults = {};
});

test("a move copies, checks, then changes the file and every address, and keeps the old copy for 7 days", async () => {
  await addFile("a");
  assert.equal(await start(), 1);
  assert.equal(await runMove("m1", deps()), "finished");

  const moved = await asset();
  assert.equal(moved.accountId, "two");
  assert.equal(moved.provider, "R2");
  assert.ok((await html()).includes(moved.url));
  assert.ok(!(await html()).includes(CLOUD));
  assert.deepEqual(audits, ["media.file.moved a"]);
  assert.equal(stored.size, 2);

  assert.deepEqual(await cleanUp(clock + 1000, deps()), { removed: 0, kept: 0 });
  clock += KEEP_MS + 1000;
  assert.deepEqual(await cleanUp(clock + 1000, deps()), { removed: 1, kept: 0 });
  assert.deepEqual([...stored.keys()], [`two/${moved.publicId}`]);
  assert.equal((await item()).state, "done");
});

test("a failure at any point before the switch leaves the file as it was, and the new copy goes", async () => {
  const points: Array<[string, typeof faults]> = [
    ["the copy is refused", { copy: () => { throw new StorageError("rejected", "file refused"); } }],
    ["the target never answers", { copy: () => { throw new StorageError("unavailable", "two did not answer"); } }],
    ["the copy cannot be read", { read: () => { throw new StorageError("unavailable", "two did not answer"); } }],
    ["the database fails", { replace: () => { throw new Error("deadlock"); } }],
  ];
  for (const [name, fault] of points) {
    await pg.exec(`DELETE FROM media_move_items; DELETE FROM media_moves; DELETE FROM media_assets; DELETE FROM posts;`);
    stored.clear();
    await addFile("a");
    await start();
    faults = fault;
    await finishMove();
    assert.equal((await repo().get("m1"))?.state, "finished", name);
    assert.equal((await item()).state, "failed", name);
    assert.ok((await item()).error, name);
    assert.equal((await asset()).accountId, "one", name);
    assert.ok((await html()).includes(`${CLOUD}/sahan/a.png`), name);
    assert.deepEqual([...stored.keys()], ["one/sahan/a"], name);
    assert.deepEqual(audits, [], name);
  }
});

test("a copy with other content is never switched to", async () => {
  await addFile("a");
  await start();
  faults.read = () => {
    for (const key of onTwo()) stored.set(key, "other");
  };
  await runMove("m1", deps());
  const failed = await item();
  assert.equal(failed.state, "failed");
  assert.match(failed.error, /not the same/);
  assert.equal((await asset()).accountId, "one");
  assert.deepEqual(onTwo(), []);
});

test("a new copy that cannot be deleted is deleted by the clean-up", async () => {
  await addFile("a");
  await start();
  faults = { replace: () => { throw new Error("deadlock"); }, remove: () => false };
  await finishMove();
  assert.equal(onTwo().length, 1);
  faults = {};
  clock += 3_600_000 + 1000;
  assert.deepEqual(await cleanUp(clock + 1000, deps()), { removed: 1, kept: 0 });
  assert.deepEqual([...stored.keys()], ["one/sahan/a"]);
});

test("a file deleted while it was copied fails, and nothing is left on the new account", async () => {
  await addFile("a");
  await start();
  faults.read = () => void 0;
  faults.copy = () => void 0;
  await pg.exec("DELETE FROM media_assets; DELETE FROM posts;");
  await runMove("m1", deps());
  assert.match((await item()).error, /deleted/);
  assert.deepEqual(onTwo(), []);
});

test("two moves never hold one file, and two runs never do one twice", async () => {
  await addFile("a");
  await addFile("b");
  assert.equal(await start(), 2);
  assert.equal(await start(() => true, "m2"), 0);
  await Promise.all([runMove("m1", deps()), runMove("m1", deps())]);
  await runMove("m1", deps());
  assert.deepEqual(audits.sort(), ["media.file.moved a", "media.file.moved b"]);
  assert.equal(onTwo().length, 2);
});

test("a full or refused target pauses the move with the reason, and a resume goes on", async () => {
  await addFile("a");
  await start();
  faults.target = () => ({ refused: "two is full." });
  assert.equal(await runMove("m1", deps()), "paused");
  assert.deepEqual([(await repo().get("m1"))?.state, (await repo().get("m1"))?.note], ["paused", "two is full."]);
  faults = { copy: () => { throw new StorageError("auth", "no", { accountId: "two" }); } };
  await repo().setState("m1", ["paused"], "running");
  assert.equal(await runMove("m1", deps()), "paused");
  assert.equal((await item()).state, "waiting");
  faults = { hold: () => { throw new AccountGoneError(); } };
  await repo().setState("m1", ["paused"], "running");
  assert.equal(await runMove("m1", deps()), "paused");
  faults = {};
  await repo().setState("m1", ["paused"], "running");
  assert.equal(await runMove("m1", deps()), "finished");
  assert.equal((await asset()).accountId, "two");
  assert.equal(onTwo().length, 1);
});

test("it waits while the database rests, stops when paused, and is found again when it stalls", async () => {
  await addFile("a");
  await start();
  faults.resting = true;
  assert.equal(await runMove("m1", deps()), "resting");
  faults = {};
  await repo().setState("m1", ["running"], "paused");
  assert.equal(await runMove("m1", deps()), "idle");
  assert.equal((await item()).state, "waiting");
  assert.deepEqual(await repo().stalled(new Date(Date.now() + 1000)), []);
  await repo().setState("m1", ["paused"], "running");
  assert.deepEqual(await repo().stalled(new Date(Date.now() - 60_000)), []);
  assert.deepEqual(await repo().stalled(new Date(Date.now() + 1000)), ["m1"]);
});

test("a cancelled move leaves the files that wait, and a retry moves the failed ones", async () => {
  await addFile("a");
  await start();
  await repo().setState("m1", ["running"], "finished");
  assert.equal(await repo().dropWaiting("m1", new Date(clock)), 1);
  assert.equal((await item()).state, "failed");
  assert.equal(await repo().retryFailed("m1"), 1);
  await repo().setState("m1", ["finished"], "running");
  assert.equal(await runMove("m1", deps()), "finished");
  assert.equal((await asset()).accountId, "two");
  assert.equal(await repo().retryFailed("m1"), 0);
});

test("a file that failed for a passing reason waits before the next try, and the move does not end without it", async () => {
  await addFile("a");
  await start();
  faults.copy = () => { throw new StorageError("unavailable", "two did not answer"); };
  assert.equal(await runMove("m1", deps()), "waiting");
  assert.equal(await runMove("m1", deps()), "waiting");
  assert.equal((await item()).attempts, 1);
  assert.equal(await repo().finish("m1"), false);
  faults = {};
  clock += 120_000;
  assert.equal(await runMove("m1", deps()), "finished");
  assert.equal((await asset()).accountId, "two");
});

test("a copy that ended after we stopped waiting is deleted an hour later", async () => {
  await addFile("a");
  await start();
  faults.copy = () => { throw new StorageError("unavailable", "two did not answer"); };
  await finishMove();
  const { toPublicId } = await item();
  stored.set(`two/${toPublicId}`, "late");
  faults = {};
  clock += 3_600_000 + 1000;
  await cleanUp(clock + 1000, deps());
  assert.deepEqual([...stored.keys()], ["one/sahan/a"]);
});

test("the pages are refreshed once per run, with everything that changed", async () => {
  await addFile("a");
  await addFile("b");
  await start();
  const calls: string[][] = [];
  await runMove("m1", { ...deps(), refresh: async (changed) => void calls.push(changed.map(({ id }) => id).sort()) });
  assert.equal(calls.length, 1);
  assert.ok(calls[0].includes("post-a") && calls[0].includes("post-b"));
});

test("a retry leaves a file that another move has taken", async () => {
  await addFile("a");
  await start();
  await repo().dropWaiting("m1", new Date(clock));
  assert.equal(await start(() => true, "m2"), 1);
  assert.equal(await repo().retryFailed("m1"), 0);
});

test("an undo puts the file and its addresses back, and the new copy goes after 7 days", async () => {
  await addFile("a");
  await start();
  await runMove("m1", deps());
  assert.deepEqual(await undoItem({ itemId: (await item()).id, actor: ACTOR }, deps()), { ok: true });
  assert.equal((await asset()).accountId, "one");
  assert.ok((await html()).includes(`${CLOUD}/sahan/a.png`));
  assert.deepEqual(await undoItem({ itemId: (await item()).id, actor: ACTOR }, deps()), { ok: false, error: "not_found" });
  clock += KEEP_MS + 1000;
  await cleanUp(clock + 1000, deps());
  assert.deepEqual([...stored.keys()], ["one/sahan/a"]);
  // It can be moved again.
  assert.equal(await start(() => true, "m2"), 1);
});

test("an undo is refused when the old copy is gone or the file is deleted, and the file stays", async () => {
  await addFile("a");
  await start();
  await runMove("m1", deps());
  const { id } = await item();
  stored.delete("one/sahan/a");
  assert.deepEqual(await undoItem({ itemId: id, actor: ACTOR }, deps()), { ok: false, error: "copy_missing" });
  assert.equal((await asset()).accountId, "two");
  stored.set("one/sahan/a", "body-a");
  await pg.exec("DELETE FROM media_assets; DELETE FROM posts;");
  assert.deepEqual(await undoItem({ itemId: id, actor: ACTOR }, deps()), { ok: false, error: "changed" });
  assert.equal((await item()).claimToken, null);
});

test("an old address saved late is corrected before the old copy is deleted", async () => {
  await addFile("a");
  await start();
  await runMove("m1", deps());
  await insert(pg, "posts", { id: "post-late", slug: "late", contentHtml: `<p><img src="${CLOUD}/sahan/a.png" alt="x" /></p>` });
  assert.deepEqual(await repo().corrections(`x ${CLOUD}/w_4/sahan/a.png`, new Date(0)), [{ from: `${CLOUD}/sahan/a.png`, to: (await asset()).url }]);
  clock += KEEP_MS + 1000;
  assert.deepEqual(await cleanUp(clock + 1000, deps()), { removed: 1, kept: 0 });
  assert.ok((await html("late")).includes((await asset()).url));
  assert.deepEqual(audits, ["media.file.moved a", "media.file.address_corrected a"]);
});

test("an address saved late follows the file through a second move", async () => {
  await addFile("a");
  await start();
  await runMove("m1", deps());
  const first = await item();
  // Moved on: its copy on two went away, and it is on one again under a new name.
  await pg.exec(`UPDATE media_move_items SET "cleanAfter" = NULL`);
  await repo().create({ id: "m2", fromAccountId: "two", toAccountId: "one", createdById: "u1" });
  await repo().addItems("m2", await repo().filesOn("two"));
  clock += 1000;
  assert.equal(await runMove("m2", deps()), "finished");
  const now = (await asset()).url;
  assert.notEqual(now, first.toUrl);
  await insert(pg, "posts", { id: "post-late", slug: "post-late", contentHtml: `<p><img src="${first.fromUrl}" alt="x" /></p>` });
  await pg.query(`UPDATE media_move_items SET "cleanAfter" = $1 WHERE id = $2`, [new Date(clock - 1000).toISOString(), first.id]);
  await cleanUp(clock + 1000, deps());
  assert.ok((await html("late")).includes(now));
});

test("a retry leaves a file that another move has moved since", async () => {
  await addFile("a");
  await start();
  await pg.exec(`UPDATE media_move_items SET state = 'failed', "openKey" = NULL`);
  await start(undefined, "m2");
  assert.equal(await runMove("m2", deps()), "finished");
  assert.equal(await repo().retryFailed("m1"), 0);
});

test("a file is in flight only while a run holds it", async () => {
  await addFile("a");
  await start();
  assert.equal(await repo().inFlight("m1"), false);
  await repo().claimNext("m1", { token: "t", now: new Date(), until: new Date(Date.now() + 60_000) });
  assert.equal(await repo().inFlight("m1"), true);
});

test("an old copy that cannot be deleted is tried again a day later", async () => {
  await addFile("a");
  await start();
  await runMove("m1", deps());
  clock += KEEP_MS + 1000;
  faults.remove = () => false;
  assert.deepEqual(await cleanUp(clock + 1000, deps()), { removed: 0, kept: 1 });
  assert.equal((await item()).state, "switched");
  faults = {};
  clock += DAY + 1000;
  assert.deepEqual(await cleanUp(clock + 1000, deps()), { removed: 1, kept: 0 });
});

test("emptying an account takes uploads, trashed files and Feedback avatars, never site files", async () => {
  await addFile("a");
  await addFile("site", { origin: "SITE" });
  const avatar = { avatarAccountId: "one", avatarPublicId: "feedback/x", avatarUrl: `${CLOUD}/feedback/x.webp` };
  await insert(pg, "feedback", { id: "f1", ...avatar });
  await insert(pg, "trash_items", { id: "t1", entityType: "MediaAsset", data: { asset: { id: "z", provider: "CLOUDINARY", accountId: "one", publicId: "sahan/z", url: `${CLOUD}/sahan/z.png`, kind: "IMAGE", format: "png", folder: "sahan", sizeBytes: 5 } } });
  await insert(pg, "trash_items", { id: "t2", entityType: "Feedback", data: { row: { ...avatar, avatarPublicId: "feedback/y", avatarUrl: `${CLOUD}/feedback/y.webp` } } });
  for (const key of ["feedback/x", "sahan/z", "feedback/y"]) stored.set(`one/${key}`, `body-${key}`);
  assert.equal(await repo().siteFilesOn("one"), 1);
  assert.equal(await start(), 4);
  assert.equal(await runMove("m1", deps()), "finished");
  assert.deepEqual(problems, []);
  assert.deepEqual((await repo().counts(["m1"])).map(({ state, files }) => [state, files]), [["switched", 4]]);
  assert.deepEqual((await repo().filesOn("one")).length, 0);
  const trashed = (await pg.query<{ data: any }>("SELECT data FROM trash_items WHERE id = 't1'")).rows[0].data.asset;
  assert.equal(trashed.accountId, "two");
});
