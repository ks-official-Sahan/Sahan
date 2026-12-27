import { randomUUID } from "node:crypto";

import type { MediaAccountRepo } from "@/lib/data/media-accounts";
import type { MediaMoveRepo, MovableFile, MoveState } from "@/lib/data/media-moves";

import type { MediaAccount } from "../registry";
import type { MoveDeps } from "./core";

// Starting and steering a move (spec #199). Pure apart from its deps. Each
// change checks the step-up window first, then writes with its audit row.

export type MoveSelection = { mediaIds: string[] } | { accountId: string };

export interface MoveActor {
  id: string;
  email: string;
  role: string;
  sid: string;
}

/** What a person sees before the start. */
export interface MovePlan {
  files: number;
  bytes: number;
  /** Files whose size was never recorded (Feedback avatars), left out of `bytes`. */
  unsized: number;
  /** Chosen, but already on the target. */
  alreadyThere: number;
  /** They stay: the site's code points to their addresses. */
  siteFiles: number;
  /** Images that leave Cloudinary for a bucket: they are no longer resized. */
  notResized: number;
  /** Why the target cannot take them, or null. */
  refused: string | null;
}

interface PlanDeps {
  moves: Pick<MediaMoveRepo, "filesOn" | "siteFilesOn" | "chosen">;
  account(id: string): Promise<MediaAccount | null>;
  target: MoveDeps["target"];
}

async function filesFor(selection: MoveSelection, moves: PlanDeps["moves"]): Promise<{ files: MovableFile[]; siteFiles: number }> {
  if ("mediaIds" in selection) return moves.chosen(selection.mediaIds);
  return { files: await moves.filesOn(selection.accountId), siteFiles: await moves.siteFilesOn(selection.accountId) };
}

const movable = (files: MovableFile[], toAccountId: string) => files.filter((file) => file.fromAccountId !== toAccountId);

export async function planMove(selection: MoveSelection, toAccountId: string, deps: PlanDeps): Promise<MovePlan> {
  const { files, siteFiles } = await filesFor(selection, deps.moves);
  const moving = movable(files, toAccountId);
  const bytes = moving.reduce((sum, file) => sum + file.sizeBytes, 0);
  const [account, room] = await Promise.all([deps.account(toAccountId), deps.target(toAccountId, bytes)]);
  return {
    files: moving.length,
    bytes,
    unsized: moving.filter((file) => file.sizeBytes === 0).length,
    alreadyThere: files.length - moving.length,
    siteFiles,
    notResized: account && account.provider !== "cloudinary" ? moving.filter((file) => file.fromProvider === "CLOUDINARY" && file.resourceType === "image").length : 0,
    refused: "refused" in room ? room.refused : null,
  };
}

interface SteerEvent {
  action: `media.move.${"started" | "paused" | "resumed" | "retried" | "cancelled"}` | "media.account.limits";
  actor: { id: string; email: string; role: string };
  entityType: "MediaMove" | "MediaAccount";
  entityId: string;
  before?: { readOnly: boolean };
  after?: { readOnly: boolean };
  meta?: Record<string, string | number | null>;
}

export interface SteerTx {
  moves: Pick<MediaMoveRepo, "filesOn" | "siteFilesOn" | "chosen" | "create" | "addItems" | "setState" | "retryFailed" | "dropWaiting">;
  accounts: Pick<MediaAccountRepo, "lock" | "get" | "update">;
  hold(account: MediaAccount): Promise<void>;
  audit(event: SteerEvent): Promise<void>;
}

export interface SteerDeps extends PlanDeps {
  requireStepUp(actor: MoveActor): Promise<{ ok: true } | { ok: false; error: "step_up_needed" | "session_ended" }>;
  transaction<T>(fn: (tx: SteerTx) => Promise<T>): Promise<T>;
  now(): number;
}

export type SteerFailure =
  | { ok: false; error: "step_up_needed" | "session_ended" | "nothing_to_move" | "changed" }
  | { ok: false; error: "refused"; reason: string };

/** Every chosen file is in another move already. */
class NothingAdded extends Error {}

const by = ({ id, email, role }: MoveActor) => ({ id, email, role });

export async function startMove(input: { actor: MoveActor; selection: MoveSelection; toAccountId: string }, deps: SteerDeps): Promise<{ ok: true; id: string; files: number } | SteerFailure> {
  const { actor, selection, toAccountId } = input;
  const window = await deps.requireStepUp(actor);
  if (!window.ok) return window;
  const plan = await planMove(selection, toAccountId, deps);
  if (plan.files === 0) return { ok: false, error: "nothing_to_move" };
  if (plan.refused) return { ok: false, error: "refused", reason: plan.refused };
  const target = await deps.account(toAccountId);
  if (!target) return { ok: false, error: "changed" };

  const id = randomUUID();
  const fromAccountId = "accountId" in selection ? selection.accountId : null;
  try {
    const files = await deps.transaction(async (tx) => {
      await tx.hold(target);
      // The lock waits for uploads being saved; then the emptied account takes no more. An environment account has no row.
      const source = fromAccountId && (await tx.accounts.lock(fromAccountId)) ? await tx.accounts.get(fromAccountId) : null;
      if (source && !source.readOnly) {
        await tx.accounts.update(source.id, { readOnly: true, updatedById: actor.id });
        await tx.audit({ action: "media.account.limits", actor: by(actor), entityType: "MediaAccount", entityId: source.id, before: { readOnly: false }, after: { readOnly: true }, meta: { moveId: id } });
      }
      await tx.moves.create({ id, fromAccountId, toAccountId, createdById: actor.id });
      const added = await tx.moves.addItems(id, movable((await filesFor(selection, tx.moves)).files, toAccountId));
      if (added === 0) throw new NothingAdded();
      await tx.audit({ action: "media.move.started", actor: by(actor), entityType: "MediaMove", entityId: id, meta: { from: fromAccountId, to: toAccountId, files: added } });
      return added;
    });
    return { ok: true, id, files };
  } catch (error) {
    if (error instanceof NothingAdded) return { ok: false, error: "nothing_to_move" };
    throw error;
  }
}

export type SteerCommand = "pause" | "resume" | "retry" | "cancel";

const RULES: Record<SteerCommand, { from: MoveState[]; to: MoveState; action: SteerEvent["action"] }> = {
  pause: { from: ["running"], to: "paused", action: "media.move.paused" },
  resume: { from: ["paused"], to: "running", action: "media.move.resumed" },
  retry: { from: ["running", "paused", "finished"], to: "running", action: "media.move.retried" },
  cancel: { from: ["running", "paused"], to: "finished", action: "media.move.cancelled" },
};

/** `changed`: the move is not in a state for this any more. */
export async function steerMove(input: { actor: MoveActor; id: string; command: SteerCommand }, deps: SteerDeps): Promise<{ ok: true } | SteerFailure> {
  const { actor, id, command } = input;
  const window = await deps.requireStepUp(actor);
  if (!window.ok) return window;
  const { from, to, action } = RULES[command];
  return deps.transaction(async (tx): Promise<{ ok: true } | SteerFailure> => {
    if (command === "retry" && (await tx.moves.retryFailed(id)) === 0) return { ok: false, error: "nothing_to_move" };
    if (!(await tx.moves.setState(id, from, to))) return { ok: false, error: "changed" };
    if (command === "cancel") await tx.moves.dropWaiting(id, new Date(deps.now()));
    await tx.audit({ action, actor: by(actor), entityType: "MediaMove", entityId: id });
    return { ok: true };
  });
}
