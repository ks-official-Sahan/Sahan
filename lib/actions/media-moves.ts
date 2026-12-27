"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { authorizeAction } from "@/lib/actions/guard";
import { audit } from "@/lib/admin/audit";
import type { AuthUser } from "@/lib/auth/dal";
import { requireStepUp } from "@/lib/auth/step-up";
import { repos, withTx } from "@/lib/data";
import { MAX_CHOSEN } from "@/lib/data/media-moves";
import { log } from "@/lib/log";
import { holdAccount } from "@/lib/media/hold";
import { undoItem } from "@/lib/media/move/core";
import { moveDeps, movesRest, roomOn } from "@/lib/media/move/deps";
import { planMove, startMove, steerMove, type MoveActor, type SteerDeps } from "@/lib/media/move/plan";
import { kick, reviveStalled } from "@/lib/media/move/steps";
import { dropMediaAccounts, findAccount } from "@/lib/media/storage";

// Moving files between Media accounts (spec #199). Each action checks its
// permission first; what changes something then needs the MFA window
// (lib/media/move/plan.ts). The work itself runs in the background (steps.ts).

const id = z.string().trim().min(1).max(80);
const selection = z.union([
  z.object({ mediaIds: z.array(z.string().trim().min(1).max(200)).min(1).max(MAX_CHOSEN) }).strict(),
  z.object({ accountId: id }).strict(),
]);
const moveSchema = z.object({ selection, toAccountId: id }).refine(({ selection: from, toAccountId }) => !("accountId" in from) || from.accountId !== toAccountId);
const steerSchema = z.object({ id, command: z.enum(["pause", "resume", "retry", "cancel"]) });
const idSchema = z.object({ id });

type Refusal = { ok: false; error: "not_allowed" | "invalid" | "unexpected" };
const refuse = (error: Refusal["error"]): Refusal => ({ ok: false, error });

const actorOf = (user: AuthUser): MoveActor => ({ id: user.id, email: user.email, role: user.role, sid: user.sid });

function deps(): SteerDeps {
  return {
    moves: repos.mediaMoves,
    account: findAccount,
    target: roomOn,
    now: Date.now,
    requireStepUp: (actor) => requireStepUp({ id: actor.id, sid: actor.sid }) as ReturnType<SteerDeps["requireStepUp"]>,
    transaction: (fn) =>
      withTx((tx) =>
        fn({
          moves: tx.mediaMoves,
          accounts: tx.mediaAccounts,
          hold: (account) => holdAccount(tx, account),
          audit: async (event) => {
            await audit(event as Parameters<typeof audit>[0], tx);
          },
        }),
      ),
  };
}

async function run<T>(what: string, work: () => Promise<T>): Promise<T | Refusal> {
  try {
    return await work();
  } catch (error) {
    log.error(`${what} failed`, { error: error instanceof Error ? error.name : "unknown" });
    return refuse("unexpected");
  }
}

function changed() {
  dropMediaAccounts();
  // With the route group: a "layout" path matches the route files, not the URL.
  revalidatePath("/admin/(panel)/media", "layout");
}

/** What a move would do. Changes nothing. */
export async function planMediaMoveAction(input: unknown) {
  const auth = await authorizeAction("manageMediaAccounts");
  if (!auth.ok) return refuse("not_allowed");
  const parsed = moveSchema.safeParse(input);
  if (!parsed.success) return refuse("invalid");
  return run("planning a media move", async () => ({ ok: true as const, plan: await planMove(parsed.data.selection, parsed.data.toAccountId, deps()) }));
}

export async function startMediaMoveAction(input: unknown) {
  const auth = await authorizeAction("manageMediaAccounts");
  if (!auth.ok) return refuse("not_allowed");
  const parsed = moveSchema.safeParse(input);
  if (!parsed.success) return refuse("invalid");
  return run("starting a media move", async () => {
    const result = await startMove({ actor: actorOf(auth.user), ...parsed.data }, deps());
    if (result.ok) {
      changed();
      await kick({ moveId: result.id });
    }
    return result;
  });
}

export async function steerMediaMoveAction(input: unknown) {
  const auth = await authorizeAction("manageMediaAccounts");
  if (!auth.ok) return refuse("not_allowed");
  const parsed = steerSchema.safeParse(input);
  if (!parsed.success) return refuse("invalid");
  return run("steering a media move", async () => {
    const result = await steerMove({ actor: actorOf(auth.user), ...parsed.data }, deps());
    if (result.ok) {
      changed();
      // Also after a cancel: it settles a file that is being copied.
      if (parsed.data.command !== "pause") await kick({ moveId: parsed.data.id });
    }
    return result;
  });
}

/** Puts one moved file back on its old account, while the old copy exists. */
export async function undoMediaMoveItemAction(input: unknown) {
  const auth = await authorizeAction("manageMediaAccounts");
  if (!auth.ok) return refuse("not_allowed");
  const parsed = idSchema.safeParse(input);
  if (!parsed.success) return refuse("invalid");
  return run("undoing a media move", async () => {
    const { user } = auth;
    const window = await deps().requireStepUp(actorOf(user));
    if (!window.ok) return window;
    const result = await undoItem({ itemId: parsed.data.id, actor: { id: user.id, email: user.email, role: user.role } }, moveDeps());
    if (result.ok) changed();
    return result;
  });
}

/** For the open page of a running move: reads its progress, and starts it again when its run was lost. */
export async function mediaMoveProgressAction(input: unknown) {
  const auth = await authorizeAction("manageMediaAccounts");
  if (!auth.ok) return refuse("not_allowed");
  const parsed = idSchema.safeParse(input);
  if (!parsed.success) return refuse("invalid");
  return run("reading a media move", async () => {
    const [move, counts, resting, inFlight] = await Promise.all([repos.mediaMoves.get(parsed.data.id), repos.mediaMoves.counts([parsed.data.id]), movesRest(), repos.mediaMoves.inFlight(parsed.data.id)]);
    if (!move) return refuse("invalid");
    const open = counts.some(({ state, files }) => (state === "waiting" || state === "copied") && files > 0);
    if (!resting && move.state !== "paused" && (open || move.state === "running")) await reviveStalled(move.id);
    return { ok: true as const, state: move.state, note: move.note, counts, resting, inFlight };
  });
}
