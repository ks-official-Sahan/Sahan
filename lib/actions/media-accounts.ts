"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { authorizeAction } from "@/lib/actions/guard";
import { hasPermission, type AuthUser } from "@/lib/auth/dal";
import { log } from "@/lib/log";
import {
  createAccount,
  importAccount,
  reencryptAccounts,
  removeAccount,
  revealField,
  setLimits,
  testAccount,
  updateAccount,
  type AccountActor,
  type AccountFailure,
} from "@/lib/media/accounts/core";
import { accountDeps } from "@/lib/media/accounts/deps";
import { refreshMediaHosts } from "@/lib/media/host-copy";
import { dropMediaAccounts } from "@/lib/media/storage";

// Media accounts (#200). Each action checks its permission first, then the core
// checks the MFA window, then does the work (lib/media/accounts/core.ts). No
// result carries a value, except a reveal's single field after its audit row.

const id = z.string().trim().min(1).max(80);
const name = z.string().trim().min(1).max(60);
const fields = z.record(z.string().max(40), z.string().max(2000));

const createSchema = z.object({ id, name, provider: z.string().max(40), settings: fields, secrets: fields });
const importSchema = z.object({ id, name: name.optional() });
const updateSchema = z.object({ id, name: name.optional(), settings: fields.optional(), secrets: fields.optional() });
const limitsSchema = z.object({ id, readOnly: z.boolean().optional(), storageCapBytes: z.number().nullable().optional(), creditCap: z.number().nullable().optional() });
const testSchema = z.object({ id });
const revealSchema = z.object({ id, field: z.string().trim().min(1).max(40) });
const removeSchema = z.object({ id, typedName: z.string().max(120) });

/** `invalid`: the input has the wrong shape. The other errors are the core's. */
export type MediaAccountRefusal = AccountFailure | { ok: false; error: "invalid" };
/** `hostsChanged`: the admin content policy changed, and an open page follows it only after a full reload. */
type WithHosts<T> = T extends { ok: true } ? T & { hostsChanged: boolean } : T;

const refuse = (error: "not_allowed" | "invalid" | "unexpected"): MediaAccountRefusal => ({ ok: false, error });

function actorOf(user: AuthUser): AccountActor {
  return { id: user.id, email: user.email, role: user.role, sid: user.sid, canReveal: hasPermission(user, "revealMediaCredentials") };
}

/** Runs the work. An error is logged by name only: its text may quote what was typed. */
async function run<T>(what: string, work: () => Promise<T>): Promise<T | MediaAccountRefusal> {
  try {
    return await work();
  } catch (error) {
    log.error(`${what} a media account failed`, { error: error instanceof Error ? error.name : "unknown" });
    return refuse("unexpected");
  }
}

/** After a change: this server's kept accounts, the proxy's copy of the hosts, and the pages that show accounts. */
async function applied<T extends { ok: boolean }>(result: T): Promise<WithHosts<T>> {
  if (!result.ok) return result as WithHosts<T>;
  dropMediaAccounts();
  const hostsChanged = await refreshMediaHosts();
  // With the route group: a "layout" path matches the route files, not the URL.
  revalidatePath("/admin/(panel)/media", "layout");
  revalidatePath("/admin/settings");
  return { ...result, hostsChanged } as unknown as WithHosts<T>;
}

export async function createMediaAccountAction(input: unknown) {
  const auth = await authorizeAction("manageMediaAccounts");
  if (!auth.ok) return refuse("not_allowed");
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) return refuse("invalid");
  return run("adding", async () => applied(await createAccount({ actor: actorOf(auth.user), ...parsed.data }, accountDeps())));
}

export async function importMediaAccountAction(input: unknown) {
  const auth = await authorizeAction("manageMediaAccounts");
  if (!auth.ok) return refuse("not_allowed");
  const parsed = importSchema.safeParse(input);
  if (!parsed.success) return refuse("invalid");
  return run("importing", async () => applied(await importAccount({ actor: actorOf(auth.user), ...parsed.data }, accountDeps())));
}

export async function updateMediaAccountAction(input: unknown) {
  const auth = await authorizeAction("manageMediaAccounts");
  if (!auth.ok) return refuse("not_allowed");
  const parsed = updateSchema.safeParse(input);
  if (!parsed.success) return refuse("invalid");
  return run("updating", async () => applied(await updateAccount({ actor: actorOf(auth.user), ...parsed.data }, accountDeps())));
}

export async function setMediaAccountLimitsAction(input: unknown) {
  const auth = await authorizeAction("manageMediaAccounts");
  if (!auth.ok) return refuse("not_allowed");
  const parsed = limitsSchema.safeParse(input);
  if (!parsed.success) return refuse("invalid");
  return run("limiting", async () => applied(await setLimits({ actor: actorOf(auth.user), ...parsed.data }, accountDeps())));
}

export async function testMediaAccountAction(input: unknown) {
  const auth = await authorizeAction("manageMediaAccounts");
  if (!auth.ok) return refuse("not_allowed");
  const parsed = testSchema.safeParse(input);
  if (!parsed.success) return refuse("invalid");
  return run("testing", async () => applied(await testAccount({ actor: actorOf(auth.user), ...parsed.data }, accountDeps())));
}

export async function removeMediaAccountAction(input: unknown) {
  const auth = await authorizeAction("manageMediaAccounts");
  if (!auth.ok) return refuse("not_allowed");
  const parsed = removeSchema.safeParse(input);
  if (!parsed.success) return refuse("invalid");
  return run("removing", async () => applied(await removeAccount({ actor: actorOf(auth.user), ...parsed.data }, accountDeps())));
}

/** Developers only. */
export async function revealMediaAccountFieldAction(input: unknown) {
  const auth = await authorizeAction("revealMediaCredentials");
  if (!auth.ok) return refuse("not_allowed");
  const parsed = revealSchema.safeParse(input);
  if (!parsed.success) return refuse("invalid");
  return run("revealing", () => revealField({ actor: actorOf(auth.user), ...parsed.data }, accountDeps()));
}

/** Developers only. Seals every account with the current key after a rotation. */
export async function reencryptMediaAccountsAction() {
  const auth = await authorizeAction("revealMediaCredentials");
  if (!auth.ok) return refuse("not_allowed");
  return run("re-encrypting", async () => applied(await reencryptAccounts({ actor: actorOf(auth.user) }, accountDeps())));
}
