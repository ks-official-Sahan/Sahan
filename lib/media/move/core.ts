import { randomBytes, randomUUID } from "node:crypto";

import { newObjectKey } from "@sahan-sac/media-kit/bucket";
import { StorageError } from "@sahan-sac/media-kit/storage";

import type { MediaProvider } from "@/lib/data/media";
import type { ChangedEntity, ClaimedItem, FileLocation, MediaMoveRepo, MoveItemPatch } from "@/lib/data/media-moves";

import { AccountGoneError } from "../hold";
import type { MediaAccount } from "../registry";
import type { MoveFiles } from "./copy";

// Moves files between Media accounts (spec #199), one bounded run at a time:
//   waiting -> copied -> switched -> done
// Copy, read the copy back, then change the media row and every saved address in
// one transaction. The old copy stays for KEEP_MS, for cached pages and an undo.
// A failure before the switch leaves the file as it was. Pure apart from its deps.

const DAY_MS = 86_400_000;
export const KEEP_MS = 7 * DAY_MS;
/** A file is not started later than this in a run, so it has at least 30 s. */
const START_WITHIN_MS = 20_000;
/** Every request of a run ends by then: the routes may run 60 s. */
const HARD_STOP_MS = 50_000;
/** The switch has ended by then, which leaves time to refresh the pages and ask for the next run. */
const SWITCHED_BY_MS = 57_000;
/** Longer than a run can last, so a claim is only taken over from a run that died. */
const CLAIM_MS = 90_000;
const MAX_ATTEMPTS = 3;
/** After a try that failed for a passing reason, times the tries so far. */
const BACK_OFF_MS = 30_000;
/** An upload cut off by us may still end at the service: its copy is deleted after this. */
const LATE_COPY_MS = 3_600_000;

export interface MoveAuditEvent {
  action: "media.file.moved" | "media.file.move_undone" | "media.file.address_corrected";
  /** Null for the background run: `meta.startedBy` names who started the move. */
  actor: { id: string; email: string; role: string } | null;
  entityType: string;
  entityId: string;
  meta: Record<string, string | null>;
}

export interface MoveTx {
  moves: Pick<MediaMoveRepo, "lockClaimed" | "update" | "finish">;
  /** holdAccount (../hold.ts). */
  hold(account: MediaAccount): Promise<void>;
  /** replaceAddress (lib/data/prisma/media-addresses.ts), then the Knowledge of what changed. */
  replace(from: FileLocation, to: FileLocation): Promise<ChangedEntity[]>;
  isUsed(file: FileLocation): Promise<boolean>;
  audit(event: MoveAuditEvent): Promise<void>;
}

export interface MoveDeps {
  moves: Pick<MediaMoveRepo, "get" | "claimNext" | "claimSwitched" | "claimCleanUp" | "movedFrom" | "update" | "counts" | "setState" | "dropWaiting">;
  /** One transaction: a throw inside rolls back every write in it. */
  transaction<T>(fn: (tx: MoveTx) => Promise<T>, /** The most it may take in all. */ budgetMs?: number): Promise<T>;
  files: MoveFiles;
  account(id: string): Promise<MediaAccount | null>;
  /** The account when it can take a file of this size now, or why not. */
  target(id: string, bytes: number): Promise<{ account: MediaAccount } | { refused: string }>;
  providerOf(account: MediaAccount): MediaProvider;
  markFull(account: MediaAccount): Promise<void>;
  /** The pages that show what changed. Runs after the commit; never throws. */
  refresh(changed: ChangedEntity[]): Promise<void>;
  /** True while the database rests: background work waits. */
  resting(): Promise<boolean>;
  now(): number;
  onProblem(info: Record<string, unknown>): void;
}

/** `more`: call again. `waiting`: call again in a while, another run has the last files or they failed a moment ago. */
export type RunOutcome = "more" | "waiting" | "idle" | "paused" | "finished" | "resting";

/** Rolls the switch back: the claim was lost, or nothing names the file any more. */
class LostClaim extends Error {}
class FileGone extends Error {}
/** The move cannot go on for any file until someone acts. */
class MustPause extends Error {}
/** This file cannot be moved, however often it is tried. */
class CannotMove extends Error {}

const fromOf = (item: ClaimedItem): FileLocation => ({ provider: item.fromProvider, accountId: item.fromAccountId, publicId: item.fromPublicId, url: item.fromUrl });
const RELEASED = { claimToken: null, claimedUntil: null } satisfies MoveItemPatch;

function toOf(item: ClaimedItem, provider: MediaProvider): FileLocation {
  if (!item.toPublicId || !item.toUrl) throw new CannotMove("The new copy has no address.");
  return { provider, accountId: item.toAccountId, publicId: item.toPublicId, url: item.toUrl };
}

/** Where the copy goes: an object key, or a full Cloudinary public id. */
function newPublicId(account: MediaAccount, item: ClaimedItem): string {
  if (account.provider !== "cloudinary") return newObjectKey(item.folder, item.format);
  const folder = item.folder.replace(/[^A-Za-z0-9_/-]/g, "").replace(/^\/+|\/+$/g, "") || "sahan";
  return `${folder}/${randomBytes(12).toString("hex")}`;
}

/** Works on a move until the time is up. Safe to call twice at once: each file is claimed. */
export async function runMove(moveId: string, deps: MoveDeps): Promise<RunOutcome> {
  // Refreshed together at the end: each refresh also tells webhooks and search engines.
  const changed: ChangedEntity[] = [];
  try {
    return await runFiles(moveId, changed, deps);
  } finally {
    if (changed.length > 0) await deps.refresh(changed);
  }
}

async function runFiles(moveId: string, changed: ChangedEntity[], deps: MoveDeps): Promise<RunOutcome> {
  const started = deps.now();
  while (deps.now() - started < START_WITHIN_MS) {
    if (await deps.resting()) return "resting";
    const token = randomUUID();
    const now = deps.now();
    const item = await deps.moves.claimNext(moveId, { token, now: new Date(now), until: new Date(now + CLAIM_MS) });
    if (!item) return settle(moveId, deps);
    const note = await step(item, token, started, changed, deps);
    if (note) {
      await deps.moves.setState(moveId, ["running"], "paused", note);
      return "paused";
    }
  }
  return "more";
}

/** Nothing left to claim: finished, or cancelled while a file was being copied. */
async function settle(moveId: string, deps: MoveDeps): Promise<RunOutcome> {
  const move = await deps.moves.get(moveId);
  if (!move) return "idle";
  if (move.state === "finished") await deps.moves.dropWaiting(moveId, new Date(deps.now()));
  if (move.state === "paused") return "idle";
  const open = (await deps.moves.counts([moveId])).some(({ state, files }) => (state === "waiting" || state === "copied") && files > 0);
  if (open) return "waiting";
  // False when a retry came first: its files wait again.
  return move.state === "finished" || (await deps.transaction((tx) => tx.moves.finish(moveId))) ? "finished" : "more";
}

/** One step of one file. Returns why the whole move must pause, or null. */
async function step(item: ClaimedItem, token: string, started: number, changed: ChangedEntity[], deps: MoveDeps): Promise<string | null> {
  const signal = AbortSignal.timeout(Math.max(1_000, started + HARD_STOP_MS - deps.now()));
  try {
    if (item.state === "waiting") await copyStep(item, token, signal, deps);
    else changed.push(...(await switchStep(item, token, signal, started + SWITCHED_BY_MS, deps)));
    return null;
  } catch (error) {
    if (error instanceof LostClaim) return null;
    if (error instanceof MustPause) {
      await deps.moves.update(item.id, token, { ...RELEASED, state: "waiting" });
      return error.message;
    }
    if (error instanceof CannotMove || error instanceof FileGone || (error instanceof StorageError && error.kind === "rejected")) {
      await fail(item, token, error.message, deps);
      return null;
    }
    // The account did not answer, the time ran out, or the database was busy: again later, a few times.
    deps.onProblem({ itemId: item.id, step: item.state, error: error instanceof StorageError ? `${error.kind}: ${error.message}` : error instanceof Error ? error.name : "unknown" });
    const attempts = item.attempts + 1;
    if (attempts >= MAX_ATTEMPTS) await fail({ ...item, attempts }, token, error instanceof StorageError ? `${error.message}.` : "It could not be moved after several tries.", deps, LATE_COPY_MS);
    else await deps.moves.update(item.id, token, { claimToken: null, claimedUntil: new Date(deps.now() + attempts * BACK_OFF_MS), attempts });
    return null;
  }
}

/** The file stays where it was, and the new copy goes. When it cannot be deleted now, the clean-up does it. */
async function fail(item: ClaimedItem, token: string, error: string, deps: MoveDeps, againAfter = 0): Promise<void> {
  const { toPublicId } = (await deps.transaction((tx) => tx.moves.lockClaimed(item.id, token))) ?? {};
  let left = againAfter > 0 && Boolean(toPublicId);
  if (toPublicId) {
    const account = await deps.account(item.toAccountId);
    const removed = account && (await deps.files.remove({ account, publicId: toPublicId, resourceType: item.resourceType }).catch(() => false));
    left ||= !removed;
  }
  await deps.moves.update(item.id, token, { ...RELEASED, state: "failed", error, attempts: item.attempts, openKey: null, cleanAfter: left ? new Date(deps.now() + againAfter) : null });
}

async function targetFor(item: ClaimedItem, deps: MoveDeps): Promise<MediaAccount> {
  const target = await deps.target(item.toAccountId, item.sizeBytes);
  if ("refused" in target) throw new MustPause(target.refused);
  return target.account;
}

/** An error of the target that every other file would meet too. */
async function targetFailed(error: unknown, target: MediaAccount, deps: MoveDeps): Promise<never> {
  if (error instanceof StorageError && (error.accountId ?? target.id) === target.id) {
    if (error.kind === "quota") {
      await deps.markFull(target);
      throw new MustPause(`${target.id} is full.`);
    }
    if (error.kind === "auth") throw new MustPause(`${target.id} refused its credentials. Test the account, then resume.`);
  }
  throw error;
}

async function copyStep(item: ClaimedItem, token: string, signal: AbortSignal, deps: MoveDeps): Promise<void> {
  const target = await targetFor(item, deps);
  const source = await deps.account(item.fromAccountId);
  if (!source) throw new CannotMove(`The account that holds it (${item.fromAccountId}) is not set up.`);
  const publicId = item.toPublicId ?? newPublicId(target, item);
  // Saved before the copy starts, so a copy cut off here can be deleted.
  if (!item.toPublicId && !(await deps.moves.update(item.id, token, { toPublicId: publicId }))) throw new LostClaim();
  const from = { account: source, publicId: item.fromPublicId, url: item.fromUrl, resourceType: item.resourceType };
  const copied = await deps.files.copy(from, { account: target, publicId, format: item.format }, signal).catch((error: unknown) => targetFailed(error, target, deps));
  if (!copied) throw new CannotMove(`${source.id} no longer has this file.`);
  await deps.moves.update(item.id, token, { ...RELEASED, state: "copied", toPublicId: copied.publicId, toUrl: copied.url, sha256: copied.sha256, sizeBytes: copied.bytes });
}

async function switchStep(item: ClaimedItem, token: string, signal: AbortSignal, deadline: number, deps: MoveDeps): Promise<ChangedEntity[]> {
  const target = await deps.account(item.toAccountId);
  if (!target) throw new MustPause(`${item.toAccountId} is not set up any more.`);
  const from = fromOf(item);
  const to = toOf(item, deps.providerOf(target));
  const stored = await deps.files.read({ account: target, publicId: to.publicId, url: to.url, resourceType: item.resourceType }, signal).catch((error: unknown) => targetFailed(error, target, deps));
  if (!stored || stored.bytes !== item.sizeBytes || stored.sha256 !== item.sha256) {
    if (item.attempts + 1 >= MAX_ATTEMPTS) throw new CannotMove("The copy is not the same as the file.");
    await deps.moves.update(item.id, token, { ...RELEASED, state: "waiting", attempts: item.attempts + 1 });
    return [];
  }
  const now = deps.now();
  return deps
    .transaction(async (tx) => {
      await tx.hold(target);
      if (!(await tx.moves.lockClaimed(item.id, token))) throw new LostClaim();
      const rows = await tx.replace(from, to);
      if (rows.length === 0) throw new FileGone("The file was deleted before it could be moved.");
      await tx.moves.update(item.id, token, { ...RELEASED, state: "switched", error: null, openKey: null, switchedAt: new Date(now), cleanAfter: new Date(now + KEEP_MS) });
      await tx.audit({ action: "media.file.moved", actor: null, entityType: item.entityType, entityId: item.entityId, meta: { from: from.accountId, to: to.accountId, moveId: item.moveId, startedBy: item.startedBy } });
      return rows;
    }, deadline - now)
    .catch((error: unknown) => {
      if (error instanceof AccountGoneError) throw new MustPause(`${target.id} was removed.`);
      throw error;
    });
}

export type UndoFailure = "not_found" | "copy_missing" | "changed";

/** Puts one moved file back, while its old copy is still there. */
export async function undoItem(input: { itemId: string; actor: { id: string; email: string; role: string } }, deps: MoveDeps): Promise<{ ok: true } | { ok: false; error: UndoFailure }> {
  const token = randomUUID();
  const now = deps.now();
  const item = await deps.moves.claimSwitched(input.itemId, { token, now: new Date(now), until: new Date(now + CLAIM_MS) });
  if (!item) return { ok: false, error: "not_found" };
  try {
    const [source, target] = await Promise.all([deps.account(item.fromAccountId), deps.account(item.toAccountId)]);
    const old = source && (await deps.files.read({ account: source, publicId: item.fromPublicId, url: item.fromUrl, resourceType: item.resourceType }, AbortSignal.timeout(HARD_STOP_MS)));
    if (!source || !old || old.sha256 !== item.sha256) return { ok: false, error: "copy_missing" };
    const from = fromOf(item);
    const to = toOf(item, target ? deps.providerOf(target) : from.provider);
    const changed = await deps.transaction(async (tx) => {
      await tx.hold(source);
      if (!(await tx.moves.lockClaimed(item.id, token))) throw new LostClaim();
      const rows = await tx.replace(to, from);
      // Moved again or deleted since: there is nothing to put back.
      if (rows.length === 0) throw new FileGone();
      await tx.moves.update(item.id, token, { ...RELEASED, state: "undone", switchedAt: new Date(now), cleanAfter: new Date(now + KEEP_MS) });
      await tx.audit({ action: "media.file.move_undone", actor: input.actor, entityType: item.entityType, entityId: item.entityId, meta: { from: to.accountId, to: from.accountId, moveId: item.moveId } });
      return rows;
    });
    await deps.refresh(changed);
    return { ok: true };
  } catch (error) {
    if (error instanceof LostClaim || error instanceof FileGone) return { ok: false, error: "changed" };
    if (error instanceof AccountGoneError) return { ok: false, error: "copy_missing" };
    throw error;
  } finally {
    // Does nothing after a success, which gave the claim back.
    await deps.moves.update(item.id, token, RELEASED).catch(() => false);
  }
}

/**
 * Deletes copies whose time is up: the old one of a moved file, the new one of a
 * failed or undone one. Addresses saved late are corrected first, and a copy
 * that is still named somewhere is kept a day longer.
 */
export async function cleanUp(deadline: number, deps: MoveDeps): Promise<{ removed: number; kept: number }> {
  const result = { removed: 0, kept: 0 };
  while (deps.now() < deadline) {
    const token = randomUUID();
    const now = deps.now();
    const item = await deps.moves.claimCleanUp({ token, now: new Date(now), until: new Date(now + CLAIM_MS) });
    if (!item) break;
    const removed = await cleanItem(item, token, deps).catch((error: unknown) => {
      deps.onProblem({ itemId: item.id, step: "clean-up", error: error instanceof Error ? error.name : "unknown" });
      return false;
    });
    result[removed ? "removed" : "kept"]++;
    const done: MoveItemPatch = { cleanAfter: null, ...(item.state === "switched" ? { state: "done" } : {}) };
    await deps.moves.update(item.id, token, { ...RELEASED, ...(removed ? done : { cleanAfter: new Date(deps.now() + DAY_MS) }) });
  }
  return result;
}

/** Where a file is now that was at `file` once: later moves and undos may have taken it further. */
async function currentOf(file: FileLocation, deps: MoveDeps): Promise<FileLocation> {
  const seen = new Set<string>();
  let current = file;
  for (;;) {
    const next = await deps.moves.movedFrom(current);
    // Each item is one step, so meeting one again would be a circle.
    if (!next || seen.has(next.id)) return current;
    seen.add(next.id);
    const target = await deps.account(next.toAccountId);
    current = next.state === "undone" ? fromOf(next) : toOf(next, target ? deps.providerOf(target) : next.fromProvider);
  }
}

async function cleanItem(item: ClaimedItem, token: string, deps: MoveDeps): Promise<boolean> {
  const oldOne = item.state === "switched";
  const accountId = oldOne ? item.fromAccountId : item.toAccountId;
  const publicId = oldOne ? item.fromPublicId : item.toPublicId;
  const account = await deps.account(accountId);
  if (!publicId) return true;
  if (!account) return false;
  // A failed file has no address anywhere: its copy was never used.
  if (item.state !== "failed") {
    const target = oldOne ? await deps.account(item.toAccountId) : account;
    const from = fromOf(item);
    const to = toOf(item, target ? deps.providerOf(target) : from.provider);
    const gone = oldOne ? from : to;
    const stays = await currentOf(oldOne ? to : from, deps);
    const { changed, used } = await deps.transaction(async (tx) => {
      if (!(await tx.moves.lockClaimed(item.id, token))) throw new LostClaim();
      const rows = await tx.replace(gone, stays);
      if (rows.length > 0) await tx.audit({ action: "media.file.address_corrected", actor: null, entityType: item.entityType, entityId: item.entityId, meta: { from: gone.accountId, to: stays.accountId, moveId: item.moveId, startedBy: item.startedBy } });
      return { changed: rows, used: await tx.isUsed(gone) };
    });
    if (changed.length > 0) await deps.refresh(changed);
    if (used) return false;
  }
  return deps.files.remove({ account, publicId, resourceType: item.resourceType });
}
