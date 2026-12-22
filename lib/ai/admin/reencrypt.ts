import "server-only";

import { credentialKeyId, credentialKeyProblem, credentialKeys, openSecretSetWithKeys, previousKeyProblem, sealSecretSet, sealedKeyIds, type CredentialKeyProblem } from "@sahan-sac/ai-core/seal";

import type { CredentialActor } from "../credentials/core";

// Re-encrypt (spec 5.2, ticket #137): every saved set is resealed with AI_CREDENTIALS_KEY.
// Pure apart from the injected transaction, step-up check and actor. Results and the one
// audit row carry provider ids and counts only, never a value or a key id.

export interface ReencryptRow {
  providerId: string;
  sealed: string;
}

export interface ReencryptAuditEvent {
  action: "ai.credential.reencrypted";
  actor: { id: string; email: string; role: string };
  entityType: "AiCredential";
  meta: { resealed: string[]; current: number; unreadable: string[]; changed: string[] };
}

export interface ReencryptTx {
  list(): Promise<ReencryptRow[]>;
  /** Writes only while the stored value is still `expected`, so a save made meanwhile is never overwritten. */
  replaceSealed(providerId: string, expected: string, sealed: string): Promise<boolean>;
  audit(event: ReencryptAuditEvent): Promise<void>;
}

export interface ReencryptDeps {
  secret: string | undefined;
  previousSecret: string | undefined;
  requireStepUp: (actor: Pick<CredentialActor, "id" | "sid">) => Promise<{ ok: true } | { ok: false; error: string }>;
  /** One transaction: a throw inside rolls back every write in it. */
  store: { transaction<T>(fn: (tx: ReencryptTx) => Promise<T>): Promise<T> };
}

export type ReencryptResult =
  | { ok: true; resealed: string[]; current: string[]; unreadable: string[]; changed: string[] }
  | { ok: false; error: "not_allowed" | "key_unavailable" | "step_up_needed" | "session_ended" };

/** Reseals every saved set that does not already use the current key. Running it again reseals nothing. */
export async function reencryptCredentials(input: { actor: CredentialActor }, deps: ReencryptDeps): Promise<ReencryptResult> {
  const { actor } = input;
  if (!actor.canReveal) return { ok: false, error: "not_allowed" };
  const check = await deps.requireStepUp(actor);
  if (!check.ok) return { ok: false, error: check.error as "step_up_needed" | "session_ended" };
  if (credentialKeyProblem(deps.secret)) return { ok: false, error: "key_unavailable" };

  const secret = deps.secret!;
  const keys = credentialKeys(secret, deps.previousSecret);
  const currentId = credentialKeyId(secret);
  return deps.store.transaction(async (tx) => {
    const resealed: string[] = [];
    const current: string[] = [];
    const unreadable: string[] = [];
    const changed: string[] = [];
    for (const row of await tx.list()) {
      let values: Record<string, string>;
      try {
        values = openSecretSetWithKeys(keys, row.providerId, row.sealed);
      } catch {
        unreadable.push(row.providerId);
        continue;
      }
      if (sealedKeyIds(row.sealed).every((id) => id === currentId)) {
        current.push(row.providerId);
        continue;
      }
      const sealed = sealSecretSet(secret, row.providerId, values);
      if (await tx.replaceSealed(row.providerId, row.sealed, sealed)) resealed.push(row.providerId);
      else changed.push(row.providerId);
    }
    // Written only when a row changed, so an audit row always pairs with a real mutation.
    if (resealed.length > 0) {
      await tx.audit({
        action: "ai.credential.reencrypted",
        actor: { id: actor.id, email: actor.email, role: actor.role },
        entityType: "AiCredential",
        meta: { resealed, current: current.length, unreadable, changed },
      });
    }
    return { ok: true, resealed, current, unreadable, changed };
  });
}

/**
 * For the Providers page: which saved sets still need the previous key, and which open with neither.
 * Read from the key ids in the stored text, so no value is opened. A damaged set counts as unopenable.
 */
export function keyUse(rows: readonly ReencryptRow[], current: string, previous: string | null): { needsPrevious: string[]; unopenable: string[] } {
  const currentId = credentialKeyId(current);
  const previousId = previous ? credentialKeyId(previous) : null;
  const needsPrevious: string[] = [];
  const unopenable: string[] = [];
  for (const row of rows) {
    let ids: string[];
    try {
      ids = sealedKeyIds(row.sealed);
    } catch {
      unopenable.push(row.providerId);
      continue;
    }
    const known = (id: string) => id === currentId || id === previousId;
    if (ids.some((id) => !known(id))) unopenable.push(row.providerId);
    else if (ids.some((id) => id === previousId)) needsPrevious.push(row.providerId);
  }
  return { needsPrevious, unopenable };
}

export interface KeyStatus {
  /** The current key is missing or short; nothing else is computed then. */
  keyProblem: CredentialKeyProblem | null;
  previousSet: boolean;
  /** The previous key is set but not usable (short). */
  previousProblem: CredentialKeyProblem | null;
  /** The saved sets could not be read, so what they need is unknown. */
  readFailed: boolean;
  /** Only true when the previous key is set, usable, and no readable saved set still needs it. */
  removable: boolean;
  /** Saved sets still sealed with the previous key. */
  needsPrevious: string[];
  /** Saved sets that open with neither key. */
  unopenable: string[];
}

/**
 * The Providers page's key picture: what is set, what still needs the previous key, what cannot be opened.
 * `rows` is null when the database could not be read: then nothing is known, so the key is never "removable".
 */
export function keyStatusOf(rows: readonly ReencryptRow[] | null, current: string | undefined, previous: string | undefined): KeyStatus {
  const keyProblem = credentialKeyProblem(current);
  const previousSet = previous !== undefined;
  const previousProblem = previousSet ? previousKeyProblem(previous) : null;
  const readFailed = rows === null;
  if (keyProblem) return { keyProblem, previousSet, previousProblem, readFailed, removable: false, needsPrevious: [], unopenable: [] };
  // The same key twice means no previous key: its ids would mark current rows as needing it.
  const usable = previousSet && previousProblem === null && previous !== current ? previous! : null;
  const use = keyUse(rows ?? [], current!, usable);
  const removable = previousSet && previousProblem === null && !readFailed && use.needsPrevious.length === 0;
  return { keyProblem, previousSet, previousProblem, readFailed, removable, ...use };
}
