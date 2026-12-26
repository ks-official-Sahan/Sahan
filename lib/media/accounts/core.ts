import { httpsBase, parseCloudinaryUrl, type StorageAccount } from "@sahan-sac/media-kit/accounts";
import { ACCOUNT_FIELDS, buildStorageAccount, type AccountField, type AccountProblem } from "@sahan-sac/media-kit/build-account";
import { credentialKeyId, credentialKeyProblem, credentialKeys, openSecretSet, sealedKeyIds, sealSecretSet, type CredentialKeyProblem } from "@sahan-sac/media-kit/seal";
import { defaultCaps } from "@sahan-sac/media-kit/usage";

import { UniqueViolation } from "@/lib/data/errors";
import type { AccountFiles, MediaAccountPatch, MediaAccountRepo, MediaAccountRow } from "@/lib/data/media-accounts";
import type { MediaUploadChainRepo } from "@/lib/data/media-upload-chains";

import { targetOf } from "../usage/figures";
import type { ConnectionResult, ConnectionStep } from "./connection-test";

// Media accounts added in the panel (spec #198, ticket #200). Pure apart from
// the injected store, step-up check, connection test and address check. Order
// of every mutation and reveal: the permission (the action, lib/actions/media-accounts.ts),
// the step-up window, then the work, with its audit row in the same transaction.
// Results and audit rows name fields and steps, never a value; the one
// exception is the result of a reveal, after its audit row is written.

export interface AccountActor {
  id: string;
  email: string;
  role: string;
  sid: string;
  /** revealMediaCredentials: reveals, re-encrypts, and may keep stored credentials when replacing some. */
  canReveal: boolean;
}

export interface AccountAuditEvent {
  action: `media.account.${"created" | "imported" | "updated" | "limits" | "tested" | "revealed" | "removed" | "reencrypted"}`;
  actor: { id: string; email: string; role: string };
  entityType: "MediaAccount";
  entityId?: string;
  before?: Limits;
  after?: Limits;
  meta?: Record<string, string | number | boolean | string[]>;
}

export interface AccountTx {
  accounts: Pick<MediaAccountRepo, "list" | "get" | "create" | "update" | "replaceSealed" | "lock" | "filesOf" | "remove">;
  chains: Pick<MediaUploadChainRepo, "dropAccount">;
  /** appendToMainUploadChain (lib/media/chains.ts): the end of a saved Main upload chain, unless it is there already. */
  joinMainChain(id: string, actor: { id: string; email: string; role: string }): Promise<unknown>;
  audit(event: AccountAuditEvent): Promise<void>;
}

export interface AccountDeps {
  /** MEDIA_CREDENTIALS_KEY, passed in. */
  secret: string | undefined;
  /** MEDIA_CREDENTIALS_KEY_PREVIOUS, passed in: opens what a rotation has not resealed yet. */
  previousSecret?: string;
  requireStepUp: (actor: Pick<AccountActor, "id" | "sid">) => Promise<{ ok: true } | { ok: false; error: "step_up_needed" | "session_ended" }>;
  store: {
    get(id: string): Promise<MediaAccountRow | null>;
    /** One transaction: a throw inside rolls back every write in it. */
    transaction<T>(fn: (tx: AccountTx) => Promise<T>): Promise<T>;
  };
  /** connection-test.ts with the guarded fetch. Never throws. */
  test: (account: StorageAccount) => Promise<ConnectionResult>;
  /** Throws when the address is not https or does not resolve to a public host. */
  assertAddress: (raw: string) => Promise<void>;
  /** The Environment accounts. */
  environment: readonly StorageAccount[];
  now?: () => Date;
}

export interface Limits {
  readOnly?: boolean;
  /** Bytes; null: no cap. */
  storageCapBytes?: number | null;
  /** Cloudinary credits a month; null: no cap. */
  creditCap?: number | null;
}

export type AccountFailure =
  | { ok: false; error: "step_up_needed" | "session_ended" | "not_allowed" | "not_found" | "typed_mismatch" | "unexpected" }
  /** MEDIA_CREDENTIALS_KEY is missing or short: nothing can be saved, tested or revealed. */
  | { ok: false; error: "key_unavailable"; reason: CredentialKeyProblem }
  /** Each wrong field and what it must be. `id`, `name` and `provider` are named the same way. */
  | { ok: false; error: "invalid_fields"; problems: AccountProblem[] }
  | { ok: false; error: "address_refused"; field: string }
  /** A panel account has this id. */
  | { ok: false; error: "id_taken" }
  /** An Environment account has this id: import it instead. */
  | { ok: false; error: "environment_id" }
  /** create: files of an earlier account still name this id. remove: files are still on the account. */
  | { ok: false; error: "in_use"; files: AccountFiles }
  /** An address changed: these secret fields must be entered again. */
  | { ok: false; error: "secrets_needed"; fields: string[] }
  /** The saved credentials open with neither key: enter the full set. */
  | { ok: false; error: "unreadable" }
  /** Someone else changed the account meanwhile: load it again. */
  | { ok: false; error: "changed" }
  | { ok: false; error: "not_saved" };

/** `test` is null when it did not count: the account was changed while it ran. */
export type SavedResult = { ok: true; id: string; test: ConnectionResult | null } | AccountFailure;

const MIN_SECRET_LENGTH = 8;
const MAX_NAME_LENGTH = 60;
const actorRef = ({ id, email, role }: AccountActor) => ({ id, email, role });
const event = (actor: AccountActor, action: AccountAuditEvent["action"], entityId: string, rest: Pick<AccountAuditEvent, "before" | "after" | "meta"> = {}): AccountAuditEvent => ({
  action,
  actor: actorRef(actor),
  entityType: "MediaAccount",
  entityId,
  ...rest,
});
const problem = (field: string, message: string): AccountFailure => ({ ok: false, error: "invalid_fields", problems: [{ field, message }] });
const specOf = (provider: string): readonly AccountField[] => (Object.hasOwn(ACCOUNT_FIELDS, provider) ? ACCOUNT_FIELDS[provider as keyof typeof ACCOUNT_FIELDS] : []);

/** The step-up window, then (when credentials are touched) the sealing key. Null when both are fine. */
async function gate(actor: AccountActor, deps: AccountDeps, needsKey: boolean): Promise<AccountFailure | null> {
  const stepUp = await deps.requireStepUp(actor);
  if (!stepUp.ok) return stepUp;
  const reason = needsKey ? credentialKeyProblem(deps.secret) : null;
  return reason ? { ok: false, error: "key_unavailable", reason } : null;
}

function openStored(row: Pick<MediaAccountRow, "id" | "sealed">, deps: AccountDeps): Record<string, string> | null {
  try {
    return openSecretSet(credentialKeys(deps.secret, deps.previousSecret), row.id, row.sealed);
  } catch {
    return null;
  }
}

/** The secret fields a row holds, from the names alone: no key is needed. A damaged row holds none. */
function storedFields(row: Pick<MediaAccountRow, "sealed">): string[] {
  try {
    return Object.keys(JSON.parse(row.sealed) as Record<string, string>).sort();
  } catch {
    return [];
  }
}

const filled = (values: Readonly<Record<string, string>>) =>
  Object.fromEntries(Object.entries(values).flatMap(([name, value]) => (value.trim() ? [[name, value.trim()]] : [])));

/** Cloudinary's dashboard gives one address, cloudinary://key:secret@cloud: taken apart here, so no other code sees it. */
function splitCloudinaryUrl(provider: string, settings: Record<string, string>, secrets: Record<string, string>): AccountFailure | null {
  const { cloudinaryUrl } = secrets;
  if (provider !== "cloudinary" || !cloudinaryUrl) return null;
  const parsed = parseCloudinaryUrl(cloudinaryUrl);
  if (!parsed) return problem("cloudinaryUrl", "must look like cloudinary://key:secret@cloud");
  delete secrets.cloudinaryUrl;
  settings.cloudName = parsed.cloudName;
  secrets.apiKey = parsed.apiKey;
  secrets.apiSecret = parsed.apiSecret;
  return null;
}

type Checked = { ok: true; account: StorageAccount; hints: Record<string, string>; sealed: string } | AccountFailure;

/** Every field, then every address. The values are sealed here, so nothing later handles them. */
async function check(input: { id: string; provider: string; settings: Record<string, string>; secrets: Record<string, string> }, deps: AccountDeps): Promise<Checked> {
  const built = buildStorageAccount({ ...input, slot: 0, capBytes: null, readOnly: false });
  if (!built.ok) return { ok: false, error: "invalid_fields", problems: built.problems };
  const short = Object.entries(input.secrets).filter(([, value]) => value.length < MIN_SECRET_LENGTH);
  if (short.length > 0) return { ok: false, error: "invalid_fields", problems: short.map(([field]) => ({ field, message: `must be at least ${MIN_SECRET_LENGTH} characters` })) };
  for (const { name } of specOf(input.provider).filter((field) => field.address && input.settings[field.name])) {
    try {
      await deps.assertAddress(input.settings[name]);
    } catch {
      return { ok: false, error: "address_refused", field: name };
    }
  }
  return {
    ok: true,
    account: built.account,
    hints: Object.fromEntries(Object.entries(input.secrets).map(([name, value]) => [name, value.slice(-4)])),
    sealed: sealSecretSet(deps.secret!, input.id, input.secrets),
  };
}

const settingsText = (settings: Record<string, string>) => JSON.stringify(Object.entries(settings ?? {}).sort(([a], [b]) => a.localeCompare(b)));

type Stored = Pick<MediaAccountRow, "id" | "settings" | "sealed">;

/** The row, locked and still as it was read: a result based on older values is not written over newer ones. */
async function unchanged(tx: AccountTx, read: Stored): Promise<"not_found" | "changed" | null> {
  if (!(await tx.accounts.lock(read.id))) return "not_found";
  const now = await tx.accounts.get(read.id);
  return now && now.sealed === read.sealed && settingsText(now.settings) === settingsText(read.settings) ? null : "changed";
}

/**
 * Runs the test and records it, unless the account changed while it ran. An
 * account that now passes and did not before joins the Main upload chain; one
 * that already passed stays where the chain has it, or out of it.
 */
async function runTest(actor: AccountActor, row: Stored, passedBefore: boolean, account: StorageAccount, deps: AccountDeps): Promise<ConnectionResult | "not_found" | "changed"> {
  const result = await deps.test(account);
  const step = result.passed ? null : result.step;
  return deps.store.transaction(async (tx) => {
    const stale = await unchanged(tx, row);
    if (stale) return stale;
    await tx.accounts.update(row.id, { testedAt: deps.now?.() ?? new Date(), testPassed: result.passed, testFailedStep: step });
    await tx.audit(event(actor, "media.account.tested", row.id, { meta: { passed: result.passed, ...(step ? { step } : {}) } }));
    if (result.passed && !passedBefore) await tx.joinMainChain(row.id, actorRef(actor));
    return result;
  });
}

/** After a save: the account is stored whatever the test says, and a test that cannot be recorded leaves it untested. */
async function savedAndTested(actor: AccountActor, saved: Stored, passedBefore: boolean, account: StorageAccount, deps: AccountDeps): Promise<SavedResult> {
  const { id } = saved;
  try {
    const test = await runTest(actor, saved, passedBefore, account, deps);
    return { ok: true, id, test: typeof test === "string" ? null : test };
  } catch {
    return { ok: true, id, test: null };
  }
}

const nameProblem = (name: string) => (name.length === 0 || name.length > MAX_NAME_LENGTH ? problem("name", `must be 1-${MAX_NAME_LENGTH} characters`) : null);

interface NewAccount {
  id: string;
  name: string;
  provider: string;
  settings: Record<string, string>;
  secrets: Record<string, string>;
  limits: Limits;
}

async function store(actor: AccountActor, action: "media.account.created" | "media.account.imported", input: NewAccount, deps: AccountDeps): Promise<SavedResult> {
  const { id, name, provider, settings, secrets, limits } = input;
  const checked = await check({ id, provider, settings, secrets }, deps);
  if (!checked.ok) return checked;
  try {
    const files = await deps.store.transaction(async (tx) => {
      // Its files would resolve to an account that does not hold them.
      if (action === "media.account.created") {
        const left = await tx.accounts.filesOf(id);
        if (left.files + left.trashed + left.avatars > 0) return left;
      }
      await tx.accounts.create({ id, provider, name, settings, sealed: checked.sealed, hints: checked.hints, updatedById: actor.id, ...limits });
      await tx.audit(event(actor, action, id, { after: limits, meta: { provider, fields: [...Object.keys(settings), ...Object.keys(secrets)].sort() } }));
      return null;
    });
    if (files) return { ok: false, error: "in_use", files };
  } catch (error) {
    if (error instanceof UniqueViolation) return { ok: false, error: "id_taken" };
    throw error;
  }
  return savedAndTested(actor, { id, settings, sealed: checked.sealed }, false, checked.account, deps);
}

/** Adds an account and tests it. The id is chosen now and never changes: every stored file names its account by it. */
export async function createAccount(
  input: { actor: AccountActor; id: string; name: string; provider: string; settings: Record<string, string>; secrets: Record<string, string> },
  deps: AccountDeps,
): Promise<SavedResult> {
  const { actor, id, provider } = input;
  const refused = await gate(actor, deps, true);
  if (refused) return refused;
  const name = input.name.trim();
  const settings = filled(input.settings);
  const secrets = filled(input.secrets);
  const wrong = nameProblem(name) ?? splitCloudinaryUrl(provider, settings, secrets);
  if (wrong) return wrong;
  if (deps.environment.some((account) => account.id === id)) return { ok: false, error: "environment_id" };
  return store(actor, "media.account.created", { id, name, provider, settings, secrets, limits: { storageCapBytes: startCap(provider) } }, deps);
}

/** R2 starts at its free 10 GB, counted as Cloudflare does (1 GB = 1000^3 bytes); the others with no cap. */
const startCap = (provider: string) => (provider === "r2" ? defaultCaps(provider).capBytes : null);

/** An Environment account as the panel stores it. */
function fromEnvironment(account: StorageAccount): Pick<NewAccount, "settings" | "secrets"> {
  if (account.provider === "cloudinary") return { settings: { cloudName: account.cloudName }, secrets: { apiKey: account.apiKey, apiSecret: account.apiSecret } };
  const { endpoint, region, bucket, publicUrl, accessKeyId, secretAccessKey } = account;
  const secrets = { accessKeyId, secretAccessKey };
  if (account.provider === "r2") return { settings: { accountId: new URL(endpoint).hostname.split(".")[0], bucket, publicUrl }, secrets };
  return { settings: { region, ...(endpoint === `https://s3.${region}.amazonaws.com` ? {} : { endpoint }), bucket, publicUrl }, secrets };
}

/** Copies an Environment account into the panel under the same id, so its files stay linked. */
export async function importAccount(input: { actor: AccountActor; id: string; name?: string }, deps: AccountDeps): Promise<SavedResult> {
  const { actor, id } = input;
  const refused = await gate(actor, deps, true);
  if (refused) return refused;
  const name = input.name?.trim() || id;
  const wrong = nameProblem(name);
  if (wrong) return wrong;
  const account = deps.environment.find((each) => each.id === id);
  if (!account) return { ok: false, error: "not_found" };
  const limits = { readOnly: account.readOnly, storageCapBytes: account.capBytes ?? startCap(account.provider) };
  return store(actor, "media.account.imported", { id, name, provider: account.provider, ...fromEnvironment(account), limits }, deps);
}

/** An address as it is used, so a trailing slash is not a change. */
const addressOf = (value: string | undefined) => (value ? (httpsBase(value) ?? value) : null);

/**
 * The name, the settings (the full set, when given) and the credentials.
 * Blank secret fields: a super admin replaces all of them or none; a developer
 * keeps the stored ones. When an address changes nobody keeps any, so a stored
 * key never travels to a new address.
 */
export async function updateAccount(
  input: { actor: AccountActor; id: string; name?: string; settings?: Record<string, string>; secrets?: Record<string, string> },
  deps: AccountDeps,
): Promise<SavedResult> {
  const { actor, id } = input;
  const refused = await gate(actor, deps, true);
  if (refused) return refused;
  const row = await deps.store.get(id);
  if (!row) return { ok: false, error: "not_found" };
  const name = input.name === undefined ? row.name : input.name.trim();
  const settings = input.settings ? filled(input.settings) : { ...row.settings };
  const entered = filled(input.secrets ?? {});
  const wrong = nameProblem(name) ?? splitCloudinaryUrl(row.provider, settings, entered);
  if (wrong) return wrong;

  const replacing = Object.keys(entered).length > 0;
  const moved = settingsText(settings) !== settingsText(row.settings);
  if (!replacing && !moved) {
    if (name === row.name) return { ok: true, id, test: null };
    const found = await deps.store.transaction(async (tx) => {
      if (!(await tx.accounts.update(id, { name, updatedById: actor.id }))) return false;
      await tx.audit(event(actor, "media.account.updated", id, { meta: { fields: ["name"] } }));
      return true;
    });
    return found ? { ok: true, id, test: null } : { ok: false, error: "not_found" };
  }

  const spec = specOf(row.provider);
  // An R2 account id is an address too: the bucket's host is built from it.
  const addressChanged = spec.some((field) => (field.address || field.name === "accountId") && addressOf(settings[field.name]) !== addressOf(row.settings?.[field.name]));
  if (addressChanged) {
    const held = storedFields(row);
    const missing = spec.filter((field) => field.secret && !entered[field.name] && (field.required || held.includes(field.name))).map((field) => field.name);
    if (missing.length > 0) return { ok: false, error: "secrets_needed", fields: missing };
  }
  let secrets = entered;
  if (!addressChanged && (!replacing || actor.canReveal)) {
    const stored = openStored(row, deps);
    if (stored) secrets = { ...stored, ...entered };
    else if (spec.some((field) => field.secret && field.required && !entered[field.name])) return { ok: false, error: "unreadable" };
  }
  const checked = await check({ id, provider: row.provider, settings, secrets }, deps);
  if (!checked.ok) return checked;

  const patch: MediaAccountPatch = { name, settings, sealed: checked.sealed, hints: checked.hints, updatedById: actor.id, testedAt: null, testPassed: null, testFailedStep: null };
  // Figures of another cloud or bucket say nothing about this one.
  if (targetOf(settings) !== targetOf(row.settings)) Object.assign(patch, { measuredBytes: null, measuredAt: null, measurement: null, measurementState: null } satisfies MediaAccountPatch);
  const changedSettings = [...new Set([...Object.keys(settings), ...Object.keys(row.settings ?? {})])].filter((field) => settings[field] !== row.settings?.[field]);
  const stale = await deps.store.transaction(async (tx) => {
    const problem = await unchanged(tx, row);
    if (problem) return problem;
    await tx.accounts.update(id, patch);
    await tx.audit(event(actor, "media.account.updated", id, { meta: { fields: [...(name === row.name ? [] : ["name"]), ...changedSettings, ...Object.keys(entered)].sort() } }));
    return null;
  });
  if (stale) return { ok: false, error: stale };
  return savedAndTested(actor, { id, settings, sealed: checked.sealed }, row.testPassed === true, checked.account, deps);
}

/** Read-only and the caps. Works without the sealing key. */
export async function setLimits(input: { actor: AccountActor; id: string } & Limits, deps: AccountDeps): Promise<{ ok: true } | AccountFailure> {
  const { actor, id, readOnly, storageCapBytes, creditCap } = input;
  const refused = await gate(actor, deps, false);
  if (refused) return refused;
  if (storageCapBytes != null && !(Number.isSafeInteger(storageCapBytes) && storageCapBytes > 0)) return problem("storageCapBytes", "must be a positive number of bytes");
  if (creditCap != null && !(Number.isFinite(creditCap) && creditCap > 0)) return problem("creditCap", "must be a positive number of credits");
  const after: Limits = Object.fromEntries(Object.entries({ readOnly, storageCapBytes, creditCap }).filter(([, value]) => value !== undefined));
  return deps.store.transaction(async (tx): Promise<{ ok: true } | AccountFailure> => {
    const row = (await tx.accounts.lock(id)) ? await tx.accounts.get(id) : null;
    if (!row) return { ok: false, error: "not_found" };
    if (creditCap != null && row.provider !== "cloudinary") return problem("creditCap", "belongs to Cloudinary accounts only");
    const before: Limits = Object.fromEntries(Object.keys(after).map((name) => [name, row[name as keyof Limits]]));
    await tx.accounts.update(id, { ...after, updatedById: actor.id });
    await tx.audit(event(actor, "media.account.limits", id, { before, after }));
    return { ok: true };
  });
}

export type TestedResult = { ok: true; test: ConnectionResult } | AccountFailure;

/** Runs the connection test again. */
export async function testAccount(input: { actor: AccountActor; id: string }, deps: AccountDeps): Promise<TestedResult> {
  const refused = await gate(input.actor, deps, true);
  if (refused) return refused;
  const row = await deps.store.get(input.id);
  if (!row) return { ok: false, error: "not_found" };
  const secrets = openStored(row, deps);
  if (!secrets) return { ok: false, error: "unreadable" };
  const built = buildStorageAccount({ id: row.id, provider: row.provider, settings: row.settings ?? {}, secrets, slot: 0, capBytes: null, readOnly: false });
  if (!built.ok) return { ok: false, error: "invalid_fields", problems: built.problems };
  const test = await runTest(input.actor, row, row.testPassed === true, built.account, deps);
  return typeof test === "string" ? { ok: false, error: test } : { ok: true, test };
}

/** One saved value, for a developer. If its audit row cannot be written, nothing is revealed. */
export async function revealField(input: { actor: AccountActor; id: string; field: string }, deps: AccountDeps): Promise<{ ok: true; value: string } | AccountFailure> {
  const { actor, id, field } = input;
  if (!actor.canReveal) return { ok: false, error: "not_allowed" };
  const refused = await gate(actor, deps, true);
  if (refused) return refused;
  const row = await deps.store.get(id);
  if (!row) return { ok: false, error: "not_found" };
  if (!storedFields(row).includes(field)) return { ok: false, error: "not_saved" };
  const secrets = openStored(row, deps);
  if (!secrets) return { ok: false, error: "unreadable" };
  try {
    await deps.store.transaction((tx) => tx.audit(event(actor, "media.account.revealed", id, { meta: { field } })));
  } catch {
    return { ok: false, error: "unexpected" };
  }
  return { ok: true, value: secrets[field] };
}

/**
 * Removes an account nothing uses, and takes it out of every Upload chain.
 * The lock comes before the count: it waits for each upload being saved
 * (lib/media/hold.ts), and an upload that comes later finds the account gone.
 */
export async function removeAccount(input: { actor: AccountActor; id: string; typedName: string }, deps: AccountDeps): Promise<{ ok: true; takesOver: "environment" | "nothing" } | AccountFailure> {
  const { actor, id } = input;
  const refused = await gate(actor, deps, false);
  if (refused) return refused;
  return deps.store.transaction(async (tx): Promise<{ ok: true; takesOver: "environment" | "nothing" } | AccountFailure> => {
    const row = (await tx.accounts.lock(id)) ? await tx.accounts.get(id) : null;
    if (!row) return { ok: false, error: "not_found" };
    if (input.typedName.trim() !== row.name) return { ok: false, error: "typed_mismatch" };
    const files = await tx.accounts.filesOf(id);
    if (files.files + files.trashed + files.avatars > 0) return { ok: false, error: "in_use", files };
    await tx.chains.dropAccount(id, actor.id);
    await tx.accounts.remove(id);
    await tx.audit(event(actor, "media.account.removed", id, { meta: { provider: row.provider, fields: storedFields(row) } }));
    return { ok: true, takesOver: deps.environment.some((account) => account.id === id) ? "environment" : "nothing" };
  });
}

/** Account ids. `changed`: saved by someone else meanwhile, so already sealed with the current key. */
export type ReencryptResult = { ok: true; resealed: string[]; current: string[]; unreadable: string[]; changed: string[] } | AccountFailure;

/** Seals every account with the current key after a rotation. Running it again reseals nothing. */
export async function reencryptAccounts(input: { actor: AccountActor }, deps: AccountDeps): Promise<ReencryptResult> {
  const { actor } = input;
  if (!actor.canReveal) return { ok: false, error: "not_allowed" };
  const refused = await gate(actor, deps, true);
  if (refused) return refused;
  const currentKey = credentialKeyId(deps.secret!);
  return deps.store.transaction(async (tx): Promise<ReencryptResult> => {
    const done = { resealed: [] as string[], current: [] as string[], unreadable: [] as string[], changed: [] as string[] };
    for (const row of await tx.accounts.list()) {
      const secrets = openStored(row, deps);
      if (!secrets) done.unreadable.push(row.id);
      else if (sealedKeyIds(row.sealed).every((key) => key === currentKey)) done.current.push(row.id);
      else done[(await tx.accounts.replaceSealed(row.id, row.sealed, sealSecretSet(deps.secret!, row.id, secrets))) ? "resealed" : "changed"].push(row.id);
    }
    // Only with a real change, so an audit row always pairs with one.
    if (done.resealed.length > 0) {
      const { action, actor: by, entityType } = event(actor, "media.account.reencrypted", "");
      await tx.audit({ action, actor: by, entityType, meta: { ...done, current: done.current.length } });
    }
    return { ok: true, ...done };
  });
}

export interface AccountView extends Pick<MediaAccountRow, "id" | "provider" | "name" | "settings" | "readOnly" | "storageCapBytes" | "creditCap" | "testedAt" | "testPassed" | "updatedAt"> {
  testFailedStep: ConnectionStep | null;
  /** Every secret field of the service. `hint`: its last 4 characters, for a developer only. */
  secrets: Array<{ name: string; label: string; required: boolean; saved: boolean; hint: string | null }>;
}

/** What the accounts page may show. Never the sealed text. */
export function accountView(row: MediaAccountRow, canReveal: boolean): AccountView {
  const { id, provider, name, settings, readOnly, storageCapBytes, creditCap, testedAt, testPassed, updatedAt } = row;
  const held = storedFields(row);
  return {
    ...{ id, provider, name, settings, readOnly, storageCapBytes, creditCap, testedAt, testPassed, updatedAt },
    testFailedStep: row.testFailedStep as ConnectionStep | null,
    secrets: specOf(provider)
      .filter((field) => field.secret)
      .map((field) => ({ name: field.name, label: field.label, required: field.required, saved: held.includes(field.name), hint: canReveal ? (row.hints?.[field.name] ?? null) : null })),
  };
}
