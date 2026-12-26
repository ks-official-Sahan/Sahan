import type { AuditEvent } from "@sahan-sac/auth-kit";

import { audit, type AuditTarget } from "@/lib/admin/audit";
import type { StepUpCheck } from "@/lib/auth/step-up-rules";
import type { Repos } from "@/lib/data";
import type { MediaUploadChainRepo, UploadChainType } from "@/lib/data/media-upload-chains";

// Changing the Upload chains (spec #198, #201). The step-up window is checked
// first, so a refused request reads and writes nothing. The write happens only
// while the chain is still the one the editor saw, together with its audit row.

export const MAX_CHAIN_ACCOUNTS = 200;

export interface ChainActor {
  id: string;
  email: string;
  role: string;
  sid: string;
}

export interface ChainSaveInput {
  actor: ChainActor;
  type: UploadChainType;
  /** The new order; null: the type follows the Main upload chain again. */
  accountIds: string[] | null;
  /** The chain the editor saw; null: none was saved. */
  expected: string[] | null;
}

export interface ChainTx {
  /** Every account saved in the panel, none of which can be removed until this transaction ends. */
  accountIds: () => Promise<string[]>;
  replace: MediaUploadChainRepo["replace"];
  audit: (event: AuditEvent) => Promise<void>;
}

export interface ChainDeps {
  requireStepUp: (actor: ChainActor) => Promise<StepUpCheck>;
  transaction: <T>(fn: (tx: ChainTx) => Promise<T>) => Promise<T>;
  /** Drops this server's kept accounts and chains. */
  dropAccounts: () => void;
}

export type ChainSaveError = "step_up_needed" | "session_ended" | "invalid" | "empty" | "too_long" | "duplicate" | "unknown_account" | "stale";
export type ChainSaveResult = { ok: true } | { ok: false; error: ChainSaveError };

function checkList(ids: string[]): ChainSaveError | null {
  if (ids.length === 0) return "empty";
  if (ids.length > MAX_CHAIN_ACCOUNTS) return "too_long";
  return new Set(ids).size === ids.length ? null : "duplicate";
}

export async function saveUploadChain({ actor, type, accountIds, expected }: ChainSaveInput, deps: ChainDeps): Promise<ChainSaveResult> {
  const window = await deps.requireStepUp(actor);
  if (!window.ok) return window;

  // The Main upload chain follows nothing, so it can be changed but not removed.
  if (accountIds === null && type === "main") return { ok: false, error: "invalid" };
  const wrong = accountIds && checkList(accountIds);
  if (wrong) return { ok: false, error: wrong };

  const error = await deps.transaction(async (tx): Promise<ChainSaveError | null> => {
    if (accountIds) {
      const known = new Set(await tx.accountIds());
      if (!accountIds.every((id) => known.has(id))) return "unknown_account";
    }
    if (!(await tx.replace(type, expected, accountIds, actor.id))) return "stale";
    await tx.audit({
      action: accountIds ? "media.chain.saved" : "media.chain.reset",
      actor: { id: actor.id, email: actor.email, role: actor.role },
      entityType: "MediaUploadChain",
      entityId: type,
      before: expected && { accountIds: expected },
      after: accountIds && { accountIds },
    });
    return null;
  });
  if (error) return { ok: false, error };
  deps.dropAccounts();
  return { ok: true };
}

/**
 * Adds an account to the end of the Main upload chain, inside the caller's
 * transaction: call it when the account passes its test for the first time, and
 * dropMediaAccounts() after the transaction. False when nothing changed: it is in
 * the chain already, or no Main upload chain is saved, where every usable account
 * takes files anyway (a chain of one would shut the others out).
 */
export async function appendToMainUploadChain(tx: Pick<Repos, "mediaUploadChains"> & AuditTarget, accountId: string, actor: Omit<ChainActor, "sid">): Promise<boolean> {
  if (!(await tx.mediaUploadChains.append("main", accountId, actor.id))) return false;
  await audit(
    { action: "media.chain.appended", actor: { id: actor.id, email: actor.email, role: actor.role }, entityType: "MediaUploadChain", entityId: "main", after: { accountId } },
    tx,
  );
  return true;
}
