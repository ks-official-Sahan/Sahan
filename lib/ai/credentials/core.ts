import { CLAUDE_KEY_PROVIDERS, credentialFieldsOf, isClaudeKeyProvider, normalizePrivateKey, refusedClaudeKey, type CredentialCheck, type CredentialField } from "@sahan-sac/ai-core/credentials";
import { credentialKeys, credentialKeyProblem, openSecretSetWithKeys, sealSecretSet, type CredentialKeyProblem } from "@sahan-sac/ai-core/seal";

// Saved provider credentials (spec section 5.3, ticket #136). Pure apart from the
// injected store, step-up check, free key check and address check: every path is
// tested with fakes. Results never carry a value, a hint or a length, except the
// one value a developer asked to reveal, and only after its audit row is written.
// The audit row names the provider and the field names, nothing else.

export interface CredentialActor {
  id: string;
  email: string;
  role: string;
  sid: string;
  /** manageAiProviders: sees hints, reveals and copies, and may keep stored fields when editing. */
  canReveal: boolean;
}

export interface StoredSet {
  sealed: string;
  hints: Record<string, string>;
  updatedById: string | null;
  updatedAt: Date;
}

export interface CredentialAuditEvent {
  action: "ai.credential.saved" | "ai.credential.revealed" | "ai.credential.removed";
  actor: { id: string; email: string; role: string };
  entityType: "AiCredential";
  entityId: string;
  meta: { provider: string; fields?: string[]; field?: string; check?: string };
}

export interface CredentialTx {
  put(providerId: string, row: Omit<StoredSet, "updatedAt">): Promise<void>;
  remove(providerId: string): Promise<boolean>;
  audit(event: CredentialAuditEvent): Promise<void>;
}

export interface CredentialStore {
  get(providerId: string): Promise<StoredSet | null>;
  /** One transaction: a throw inside rolls back every write in it. */
  transaction<T>(fn: (tx: CredentialTx) => Promise<T>): Promise<T>;
}

export interface CredentialDeps {
  /** AI_CREDENTIALS_KEY, passed in. */
  secret: string | undefined;
  /** AI_CREDENTIALS_KEY_PREVIOUS, passed in: tried second for values sealed before a rotation. */
  previousSecret?: string;
  requireStepUp: (actor: Pick<CredentialActor, "id" | "sid">) => Promise<{ ok: true } | { ok: false; error: string }>;
  store: CredentialStore;
  check: (providerId: string, values: Record<string, string>) => Promise<CredentialCheck>;
  /** Throws when the address is not https or does not resolve to a public host. */
  assertAddress: (raw: string) => Promise<void>;
  /** The provider's display name, or null when the provider is unknown. Typed confirmation compares against it. */
  labelOf: (providerId: string) => string | null;
  environmentConfigured: (providerId: string) => boolean;
}

const MIN_SECRET_LENGTH = 8;
const actorRef = (actor: CredentialActor) => ({ id: actor.id, email: actor.email, role: actor.role });

export type CredentialError =
  | "step_up_needed"
  | "session_ended"
  | "not_allowed"
  | "unknown_provider"
  | "key_unavailable"
  | "incomplete"
  | "secrets_needed"
  | "too_short"
  | "address_refused"
  | "subscription_token"
  | "check_failed"
  | "not_saved"
  | "unreadable"
  | "typed_mismatch"
  | "unexpected";

export type SaveResult = { ok: true; check: CredentialCheck } | { ok: false; error: CredentialError; reason?: CredentialKeyProblem; check?: CredentialCheck };

const keyProblemOf = (secret: string | undefined): CredentialKeyProblem | null => credentialKeyProblem(secret);

/** Opens a stored set; null when no usable key opens it. */
function openStored(keys: readonly string[], providerId: string, stored: StoredSet): Record<string, string> | null {
  try {
    return openSecretSetWithKeys(keys, providerId, stored.sealed);
  } catch {
    return null;
  }
}

/** The fields a stored set holds, read from the sealed text's keys (plaintext names, no key needed). */
export function storedFieldNames(stored: StoredSet): string[] {
  try {
    return Object.keys(JSON.parse(stored.sealed) as Record<string, string>).sort();
  } catch {
    // A damaged row lists no fields: it shows as unreadable and can still be removed.
    return [];
  }
}

function gatherValues(
  spec: readonly CredentialField[],
  input: { actor: CredentialActor; values: Record<string, string>; stored: Record<string, string> | null },
): { values: Record<string, string> } | { error: CredentialError } {
  const submitted = Object.fromEntries(
    spec.flatMap((field) => {
      const value = (input.values[field.name] ?? "").trim();
      return value ? [[field.name, field.name === "GOOGLE_PRIVATE_KEY" ? normalizePrivateKey(value) : value]] : [];
    }),
  );
  // A developer changing an address re-enters every secret: a kept key must never travel to a new address.
  // Only a stored secret that would be kept counts: a keyless gateway has none to keep.
  const addressSubmitted = spec.some((field) => field.address && submitted[field.name]);
  const keptSecret = spec.some((field) => field.secret && !submitted[field.name] && input.stored?.[field.name]);
  if (input.actor.canReveal && addressSubmitted && keptSecret) return { error: "secrets_needed" };

  const values: Record<string, string> = {};
  for (const field of spec) {
    const value = submitted[field.name];
    if (value) {
      values[field.name] = value;
    } else if (input.actor.canReveal && input.stored?.[field.name]) {
      values[field.name] = input.stored[field.name];
    } else if (field.required) {
      return { error: "incomplete" };
    }
  }
  for (const field of spec) if (field.secret && values[field.name] && values[field.name].length < MIN_SECRET_LENGTH) return { error: "too_short" };
  return { values };
}

export async function saveCredential(
  input: { actor: CredentialActor; providerId: string; values: Record<string, string>; acceptFailedCheck: boolean },
  deps: CredentialDeps,
): Promise<SaveResult> {
  const { actor, providerId } = input;
  const check = await deps.requireStepUp(actor);
  if (!check.ok) return { ok: false, error: check.error as CredentialError };
  const spec = credentialFieldsOf(providerId);
  const label = deps.labelOf(providerId);
  if (spec.length === 0 || !label) return { ok: false, error: "unknown_provider" };
  const problem = keyProblemOf(deps.secret);
  if (problem) return { ok: false, error: "key_unavailable", reason: problem };

  // A set that cannot be opened is replaced by a complete submission; an incomplete one says so.
  let stored: Record<string, string> | null = null;
  let storedUnreadable = false;
  if (actor.canReveal) {
    const row = await deps.store.get(providerId);
    if (row) {
      stored = openStored(credentialKeys(deps.secret, deps.previousSecret), providerId, row);
      storedUnreadable = !stored;
    }
  }
  const gathered = gatherValues(spec, { actor, values: input.values, stored });
  if ("error" in gathered) return { ok: false, error: gathered.error === "incomplete" && storedUnreadable ? "unreadable" : gathered.error };
  const values = gathered.values;

  // A subscription token is not an API key: refused before any address or provider call (ticket #151).
  if (isClaudeKeyProvider(providerId) && refusedClaudeKey(values[CLAUDE_KEY_PROVIDERS[providerId]!]) !== null) return { ok: false, error: "subscription_token" };

  for (const field of spec) if (field.address && values[field.name]) {
    try {
      await deps.assertAddress(values[field.name]);
    } catch {
      return { ok: false, error: "address_refused" };
    }
  }

  const result = await deps.check(providerId, values);
  if (result.status === "failed" && !input.acceptFailedCheck) return { ok: false, error: "check_failed", check: result };

  const fields = Object.keys(values).sort();
  const hints = Object.fromEntries(spec.filter((field) => field.secret && values[field.name]).map((field) => [field.name, values[field.name].slice(-4)]));
  await deps.store.transaction(async (tx) => {
    await tx.put(providerId, { sealed: sealSecretSet(deps.secret!, providerId, values), hints, updatedById: actor.id });
    await tx.audit({ action: "ai.credential.saved", actor: actorRef(actor), entityType: "AiCredential", entityId: providerId, meta: { provider: providerId, fields, check: result.status } });
  });
  return { ok: true, check: result };
}

export type RevealResult = { ok: true; value: string } | { ok: false; error: CredentialError };

export async function revealCredential(input: { actor: CredentialActor; providerId: string; field: string }, deps: CredentialDeps): Promise<RevealResult> {
  const { actor, providerId, field } = input;
  if (!actor.canReveal) return { ok: false, error: "not_allowed" };
  const check = await deps.requireStepUp(actor);
  if (!check.ok) return { ok: false, error: check.error as CredentialError };
  const problem = keyProblemOf(deps.secret);
  if (problem) return { ok: false, error: "key_unavailable" };
  if (!credentialFieldsOf(providerId).some((each) => each.name === field)) return { ok: false, error: "not_saved" };
  const row = await deps.store.get(providerId);
  if (!row) return { ok: false, error: "not_saved" };
  const values = openStored(credentialKeys(deps.secret, deps.previousSecret), providerId, row);
  if (!values || !(field in values)) return { ok: false, error: values ? "not_saved" : "unreadable" };
  // The audit row is part of the transaction; if it fails, the value never leaves this function.
  try {
    await deps.store.transaction((tx) => tx.audit({ action: "ai.credential.revealed", actor: actorRef(actor), entityType: "AiCredential", entityId: providerId, meta: { provider: providerId, field } }));
  } catch {
    return { ok: false, error: "unexpected" };
  }
  return { ok: true, value: values[field] };
}

export type RemoveResult = { ok: true; takesOver: "environment" | "nothing" } | { ok: false; error: CredentialError };

export async function removeCredential(input: { actor: CredentialActor; providerId: string; typedName: string }, deps: CredentialDeps): Promise<RemoveResult> {
  const { actor, providerId } = input;
  const check = await deps.requireStepUp(actor);
  if (!check.ok) return { ok: false, error: check.error as CredentialError };
  const label = deps.labelOf(providerId);
  if (!label) return { ok: false, error: "unknown_provider" };
  if (input.typedName.trim() !== label) return { ok: false, error: "typed_mismatch" };
  const row = await deps.store.get(providerId);
  if (!row) return { ok: false, error: "not_saved" };
  const fields = storedFieldNames(row);
  await deps.store.transaction(async (tx) => {
    await tx.remove(providerId);
    await tx.audit({ action: "ai.credential.removed", actor: actorRef(actor), entityType: "AiCredential", entityId: providerId, meta: { provider: providerId, fields } });
  });
  return { ok: true, takesOver: deps.environmentConfigured(providerId) ? "environment" : "nothing" };
}

export interface CredentialViewField {
  name: string;
  label: string;
  secret: boolean;
  required: boolean;
  address: boolean;
  /** Whether a saved set holds this field. */
  saved: boolean;
  /** Last 4 characters of a secret, for a developer only; null otherwise. */
  hint: string | null;
}

export interface CredentialView {
  source: "saved" | "environment" | "none";
  fields: CredentialViewField[];
  updatedAt: Date | null;
}

/** What the Providers page may show. Hints go only to a developer; a super admin gets configured and where from. */
export function credentialView(input: { providerId: string; stored: { fields: string[]; hints: Record<string, string>; updatedAt: Date } | null; environmentConfigured: boolean; canReveal: boolean }): CredentialView {
  const source = input.stored ? "saved" : input.environmentConfigured ? "environment" : "none";
  const fields = credentialFieldsOf(input.providerId).map((field) => ({
    name: field.name,
    label: field.label,
    secret: field.secret,
    required: field.required,
    address: field.address,
    saved: input.stored?.fields.includes(field.name) ?? false,
    hint: input.canReveal && input.stored ? (input.stored.hints[field.name] ?? null) : null,
  }));
  return { source, fields, updatedAt: input.stored?.updatedAt ?? null };
}

/**
 * Opens every saved set with the key. A set that does not open is reported by provider id;
 * it is never used, and the environment's set (if any) stands for that provider.
 */
export function openAll(keys: readonly string[], rows: ReadonlyArray<{ providerId: string; sealed: string }>): { values: Record<string, Record<string, string>>; unreadable: string[] } {
  const values: Record<string, Record<string, string>> = {};
  const unreadable: string[] = [];
  for (const row of rows) {
    try {
      values[row.providerId] = openSecretSetWithKeys(keys, row.providerId, row.sealed);
    } catch {
      unreadable.push(row.providerId);
    }
  }
  return { values, unreadable };
}
