"use server";

import { revalidatePath } from "next/cache";

import { authorizeAction } from "@/lib/actions/guard";
import { done, fail, type ActionState } from "@/lib/actions/state";
import { audit } from "@/lib/admin/audit";
import { invalidate } from "@/lib/cache/invalidate";
import { TAGS } from "@/lib/cache/tags";
import { withTx } from "@/lib/data";
import { newApiCredentials } from "@/lib/github-feed/signing";
import { log } from "@/lib/log";
import { githubFeedSchema } from "@/lib/settings/schema";
import { getSetting, updateSetting } from "@/lib/settings/service";
import { webhookMasterSecret } from "@/lib/webhooks/dispatch";
import { sealSecret } from "@/lib/webhooks/secret-box";

// API clients of the signed GitHub feed, and what the feed shows
// (/admin/api-clients). Gate: manageApiClients, split out of manageSettings. A client's
// secret is shown once, in the action's response, and stored sealed.

const PAGE_PATH = "/admin/api-clients";
/** The public page with the GitHub section. */
const PUBLIC_GITHUB_PATH = "/about";
const NO_KEY = "API clients need INTERNAL_SIGNING_SECRET to be set on the server.";
const MAX_CLIENTS = 10;
const NAME_MAX = 80;

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

export async function createApiClientAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("manageApiClients");
  if (!auth.ok) return fail(auth.error);
  const master = webhookMasterSecret();
  if (!master) return fail(NO_KEY);

  const name = String(formData.get("name") ?? "").trim();
  if (!name) return fail("Name the client.", { name: "Required, e.g. the site that calls the feed." });
  if (name.length > NAME_MAX) return fail("The name is too long.", { name: `Keep it under ${NAME_MAX} characters.` });

  try {
    const { keyId, secret } = newApiCredentials();
    // Count and create in one serializable transaction, so two creates at once cannot pass the cap.
    const created = await withTx(
      async (tx) => {
        if ((await tx.apiClients.count()) >= MAX_CLIENTS) return false;
        const client = await tx.apiClients.create({ name, keyId, secretCipher: sealSecret(secret, master), createdById: auth.user.id });
        await audit({ action: "apiClient.created", actor: auth.user, entityType: "ApiClient", entityId: client.id, after: { name, keyId } }, tx);
        return true;
      },
      { isolationLevel: "Serializable" }
    );
    if (!created) return fail(`You can have up to ${MAX_CLIENTS} clients.`);
    revalidatePath(PAGE_PATH);
    return done(`Client added. Key id: ${keyId}. Copy the secret now: it is not shown again.`, { secret, keyId });
  } catch (error) {
    log.error("api client create failed", { error: errorText(error) });
    return fail("Something went wrong. Please try again.");
  }
}

async function clientAction(
  formData: FormData,
  run: (id: string, actor: { id: string; email: string }, master: string) => Promise<ActionState>
): Promise<ActionState> {
  const auth = await authorizeAction("manageApiClients");
  if (!auth.ok) return fail(auth.error);
  const master = webhookMasterSecret();
  if (!master) return fail(NO_KEY);
  const id = String(formData.get("id") ?? "");
  if (!id) return fail("Client not found.");
  try {
    return await run(id, auth.user, master);
  } catch (error) {
    log.error("api client action failed", { error: errorText(error) });
    return fail("Something went wrong. Please try again.");
  }
}

export async function rotateApiClientAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  return clientAction(formData, async (id, actor, master) => {
    const { secret } = newApiCredentials();
    const updated = await withTx(async (tx) => {
      const row = await tx.apiClients.rotate(id, sealSecret(secret, master));
      if (row) await audit({ action: "apiClient.secret_rotated", actor, entityType: "ApiClient", entityId: id }, tx);
      return row;
    });
    if (!updated) return fail("Client not found.");
    revalidatePath(PAGE_PATH);
    return done("New secret made. The old one stops working now: update the caller with this one.", { secret });
  });
}

export async function deleteApiClientAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  return clientAction(formData, async (id, actor) => {
    const deleted = await withTx(async (tx) => {
      const row = await tx.apiClients.delete(id);
      if (row) await audit({ action: "apiClient.deleted", actor, entityType: "ApiClient", entityId: id, before: { name: row.name, keyId: row.keyId } }, tx);
      return row;
    });
    if (!deleted) return fail("Client not found.");
    revalidatePath(PAGE_PATH);
    return done("Client revoked. Its next request is refused.");
  });
}

const ids = (formData: FormData, name: string) =>
  [...new Set(formData.getAll(name).map(Number))].filter((id) => Number.isInteger(id) && id > 0);

/** Repo choices: hide, show a private one, and a feature position (blank: not featured). */
export async function updateGitHubFeedAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("manageApiClients");
  if (!auth.ok) return fail(auth.error);

  const positions: [number, number][] = [];
  for (const [key, value] of formData.entries()) {
    if (!key.startsWith("feature:") || typeof value !== "string" || !value.trim()) continue;
    const id = Number(key.slice("feature:".length));
    const position = Number(value);
    if (!Number.isInteger(id) || id <= 0 || !Number.isFinite(position)) return fail("Feature positions must be numbers.");
    positions.push([position, id]);
  }
  // The form lists only the repos GitHub returned this time (no private ones
  // without a token). Choices for repos it didn't list are kept, not cleared.
  // shortcut: read-then-write, so two admins saving at once keep the later save; add a version check if several people manage this.
  const known = new Set(ids(formData, "known"));
  const current = await getSetting("github.feed");
  const unlisted = (list: number[]) => list.filter((id) => !known.has(id));
  const parsed = githubFeedSchema.safeParse({
    featured: [...positions.sort((a, b) => a[0] - b[0]).map(([, id]) => id), ...unlisted(current.featured)],
    hidden: [...ids(formData, "hidden"), ...unlisted(current.hidden)],
    shownPrivate: [...ids(formData, "shownPrivate"), ...unlisted(current.shownPrivate)],
    showPublicEvents: formData.get("showPublicEvents") === "on",
    showPrivateEvents: formData.get("showPrivateEvents") === "on",
  });
  if (!parsed.success) return fail("Could not save the GitHub feed settings.");

  await updateSetting("github.feed", parsed.data, auth.user);
  // /about's GitHub section reads these settings (lib/github-feed/public.ts).
  await invalidate({ tags: [TAGS.githubFeed], paths: [PUBLIC_GITHUB_PATH] });
  revalidatePath(PAGE_PATH);
  return done("GitHub feed saved. Callers see it on their next request.");
}

/** Fetches GitHub again on the next read instead of waiting for the hourly refresh. */
export async function refreshGitHubFeedAction(_previous: ActionState, _formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("manageApiClients");
  if (!auth.ok) return fail(auth.error);
  await invalidate({ tags: [TAGS.githubFeed], paths: [PUBLIC_GITHUB_PATH] });
  revalidatePath(PAGE_PATH);
  return done("GitHub data refreshed.");
}
