import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import type { MovableFile } from "@/lib/data/media-moves";

import type { MediaAccount } from "../registry";
import { planMove, startMove, steerMove, type SteerDeps } from "./plan";

const actor = { id: "u1", email: "a@example.com", role: "developer", sid: "s1" };
const BUCKET = { id: "two", provider: "r2" } as unknown as MediaAccount;
const file = (id: string, over: Partial<MovableFile> = {}): MovableFile => ({
  entityType: "MediaAsset", entityId: id, label: id, resourceType: "image", format: "png", folder: "f", sizeBytes: 10,
  fromProvider: "CLOUDINARY", fromAccountId: "one", fromPublicId: id, fromUrl: `https://x.example/${id}`, ...over,
});

let onAccount: MovableFile[];
let window: { ok: true } | { ok: false; error: "step_up_needed" };
let refused: string | null;
let row: { id: string; readOnly: boolean } | null;
let free: (files: readonly MovableFile[]) => number;
let state: string;
let failedFiles: number;
let log: string[];

beforeEach(() => {
  onAccount = [file("a"), file("b")];
  window = { ok: true };
  refused = null;
  row = { id: "one", readOnly: false };
  free = (files) => files.length;
  state = "running";
  failedFiles = 0;
  log = [];
});

const moves = {
  filesOn: async () => onAccount,
  siteFilesOn: async () => 3,
  chosen: async () => ({ files: onAccount, siteFiles: 1 }),
};

const deps = (): SteerDeps => ({
  moves,
  account: async (id) => (id === "two" ? BUCKET : null),
  target: async () => (refused ? { refused } : { account: BUCKET }),
  now: () => 0,
  requireStepUp: async () => window,
  // Like the database: a throw leaves nothing behind.
  async transaction(fn) {
    const before = [...log];
    try {
      return await fn({
        moves: {
          ...moves,
          create: async () => void log.push("create"),
          addItems: async (_, files) => free(files),
          setState: async (_, from, to) => {
            if (!(from as readonly string[]).includes(state)) return false;
            log.push(`state ${to}`);
            return true;
          },
          retryFailed: async () => failedFiles,
          dropWaiting: async () => (log.push("drop"), 1),
        },
        accounts: { lock: async () => row !== null, get: async () => row, update: async (_: string, patch: { readOnly?: boolean }) => void log.push(`readOnly ${patch.readOnly}`) } as never,
        hold: async () => void log.push("hold"),
        audit: async (event) => void log.push(event.action),
      });
    } catch (error) {
      log = before;
      throw error;
    }
  },
});

test("the plan counts what moves, what stays and what loses resizing", async () => {
  onAccount = [file("a"), file("b", { sizeBytes: 0 }), file("v", { resourceType: "video", sizeBytes: 100 }), file("c", { fromAccountId: "two" })];
  assert.deepEqual(await planMove({ accountId: "one" }, "two", deps()), { files: 3, bytes: 110, unsized: 1, alreadyThere: 1, siteFiles: 3, notResized: 2, refused: null });
  refused = "two is full.";
  assert.equal((await planMove({ mediaIds: ["a"] }, "two", deps())).refused, "two is full.");
});

test("emptying an account makes it read-only in the same transaction, each step with its audit row", async () => {
  const result = await startMove({ actor, selection: { accountId: "one" }, toAccountId: "two" }, deps());
  assert.ok(result.ok && result.files === 2);
  assert.deepEqual(log, ["hold", "readOnly true", "media.account.limits", "create", "media.move.started"]);
});

test("chosen files, and an Environment account, change no account", async () => {
  assert.ok((await startMove({ actor, selection: { mediaIds: ["a", "b"] }, toAccountId: "two" }, deps())).ok);
  row = null;
  assert.ok((await startMove({ actor, selection: { accountId: "one" }, toAccountId: "two" }, deps())).ok);
  assert.ok(!log.some((entry) => entry.startsWith("readOnly")));
});

test("a refused start changes nothing", async () => {
  const start = () => startMove({ actor, selection: { accountId: "one" }, toAccountId: "two" }, deps());
  // Every file is in another move: the read-only change is rolled back too.
  free = () => 0;
  assert.deepEqual(await start(), { ok: false, error: "nothing_to_move" });
  refused = "two is full.";
  assert.deepEqual(await start(), { ok: false, error: "refused", reason: "two is full." });
  onAccount = [];
  assert.deepEqual(await start(), { ok: false, error: "nothing_to_move" });
  window = { ok: false, error: "step_up_needed" };
  assert.deepEqual(await start(), window);
  assert.deepEqual(log, []);
});

test("a move is steered only from a state that allows it, and each step is audited", async () => {
  const steer = (command: "pause" | "resume" | "retry" | "cancel") => steerMove({ actor, id: "m1", command }, deps());
  assert.deepEqual(await steer("resume"), { ok: false, error: "changed" });
  assert.deepEqual(await steer("retry"), { ok: false, error: "nothing_to_move" });
  assert.deepEqual(log, []);
  await steer("pause");
  state = "finished";
  failedFiles = 2;
  assert.deepEqual(await steer("retry"), { ok: true });
  assert.deepEqual(await steer("cancel"), { ok: false, error: "changed" });
  state = "paused";
  await steer("cancel");
  assert.deepEqual(log, ["state paused", "media.move.paused", "state running", "media.move.retried", "state finished", "drop", "media.move.cancelled"]);
  window = { ok: false, error: "step_up_needed" };
  assert.deepEqual(await steer("pause"), window);
});
