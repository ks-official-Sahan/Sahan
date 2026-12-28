"use server";

import { revalidatePath } from "next/cache";

import { authorizeAction } from "@/lib/actions/guard";
import { done, fail, type ActionState } from "@/lib/actions/state";
import { audit } from "@/lib/admin/audit";
import { DEFAULT_API_CLIENT_CONFIG, orderFeatured, parseApiClientConfig, type ApiClientConfig } from "@/lib/api-clients/config";
import { invalidate } from "@/lib/cache/invalidate";
import { forTraining } from "@/lib/cache/plan";
import { TAGS } from "@/lib/cache/tags";
import { loadExternal, syncKnowledge } from "@/lib/chatbot/knowledge/sync";
import { withTx } from "@/lib/data";
import { newApiCredentials, ROTATION_OVERLAP_MS } from "@/lib/github-feed/signing";
import { isLastGoodCopy } from "@/lib/github-feed/last-good";
import { readGitHubSnapshot } from "@/lib/github-feed/source";
import { log } from "@/lib/log";
import { readNpmSnapshot } from "@/lib/npm/source";
import { githubFeedSchema, sitePackagesSchema, type GitHubFeedSetting, type PackageChoice } from "@/lib/settings/schema";
import { getSetting, updateSetting } from "@/lib/settings/service";
import { webhookMasterSecret } from "@/lib/webhooks/dispatch";
import { sealSecret } from "@/lib/webhooks/secret-box";
import { forgetKept } from "@/lib/neon/kept";

// API clients of the signed GitHub feed, and what the feed shows
// (/admin/api-clients). Gate: manageApiClients, split out of manageSettings. A client's
// secret is shown once, in the action's response, and stored sealed.

const PAGE_PATH = "/admin/api-clients";
/** The public pages that show GitHub or npm data: `/about` (both sections) and `/cv` (GitHub stats and top repositories). */
const PUBLIC_GITHUB_PATHS = ["/about", "/cv"];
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

  const config: ApiClientConfig = {
    ...DEFAULT_API_CLIENT_CONFIG,
    packages: { ...DEFAULT_API_CLIENT_CONFIG.packages, show: formData.get("showPackages") === "on" },
  };

  try {
    const { keyId, secret } = newApiCredentials();
    // Count and create in one serializable transaction, so two creates at once cannot pass the cap.
    const created = await withTx(
      async (tx) => {
        if ((await tx.apiClients.count()) >= MAX_CLIENTS) return false;
        const client = await tx.apiClients.create({ name, keyId, secretCipher: sealSecret(secret, master), createdById: auth.user.id, config });
        await audit({ action: "apiClient.created", actor: auth.user, entityType: "ApiClient", entityId: client.id, after: { name, keyId, ...configSummary(config) } }, tx);
        return true;
      },
      { isolationLevel: "Serializable" }
    );
    if (!created) return fail(`You can have up to ${MAX_CLIENTS} clients.`);
    await forgetKept(TAGS.apiClients);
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

/**
 * `mode=revoke` stops the old secret now (it has leaked); anything else keeps
 * it valid for ROTATION_OVERLAP_MS, so the calling site keeps working until it
 * is deployed with the new one.
 */
export async function rotateApiClientAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  return clientAction(formData, async (id, actor, master) => {
    const revoke = formData.get("mode") === "revoke";
    const until = revoke ? null : new Date(Date.now() + ROTATION_OVERLAP_MS);
    const { secret } = newApiCredentials();
    const updated = await withTx(async (tx) => {
      const row = await tx.apiClients.rotate(id, sealSecret(secret, master), until);
      if (row) {
        await audit(
          { action: "apiClient.secret_rotated", actor, entityType: "ApiClient", entityId: id, after: { oldSecretValidUntil: until ? until.toISOString() : "revoked" } },
          tx
        );
      }
      return row;
    });
    if (!updated) return fail("This client was not found, or its secret changed a moment ago. Reload and try again.");
    await forgetKept(TAGS.apiClients);
    revalidatePath(PAGE_PATH);
    revalidatePath(`${PAGE_PATH}/${id}`);
    return done(
      revoke
        ? "New secret made. The old one stops working now: update the caller with this one."
        : "New secret made. The old one keeps working for 24 hours: update the caller with this one before then.",
      { secret }
    );
  });
}

export async function endApiClientOverlapAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  return clientAction(formData, async (id, actor) => {
    const updated = await withTx(async (tx) => {
      const row = await tx.apiClients.endOverlap(id);
      if (row) await audit({ action: "apiClient.overlap_ended", actor, entityType: "ApiClient", entityId: id }, tx);
      return row;
    });
    if (!updated) return fail("Client not found.");
    await forgetKept(TAGS.apiClients);
    revalidatePath(PAGE_PATH);
    revalidatePath(`${PAGE_PATH}/${id}`);
    return done("The old secret no longer works.");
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
    await forgetKept(TAGS.apiClients);
    revalidatePath(PAGE_PATH);
    revalidatePath(`${PAGE_PATH}/${id}`);
    return done("Client revoked. Its next request is refused.");
  });
}

const ids = (formData: FormData, name: string) =>
  [...new Set(formData.getAll(name).map(Number))].filter((id) => Number.isInteger(id) && id > 0);
const names = (formData: FormData, name: string) => [...new Set(formData.getAll(name).filter((value): value is string => typeof value === "string"))];

/** "feature:<key>" inputs as [position, key]. Null when a position is not a number. */
function featurePositions(formData: FormData, prefix: string): [number, string][] | null {
  const positions: [number, string][] = [];
  for (const [key, value] of formData.entries()) {
    if (!key.startsWith(prefix) || typeof value !== "string" || !value.trim()) continue;
    const position = Number(value);
    if (!Number.isFinite(position)) return null;
    positions.push([position, key.slice(prefix.length)]);
  }
  return positions;
}

/**
 * Repo choices from the form: hide, show a private one, and a feature position
 * (blank: not featured). The form lists only the repos GitHub returned this
 * time (no private ones without a token), so choices for repos it didn't list
 * are kept from `current`, not cleared.
 */
function readFeedForm(formData: FormData, current: GitHubFeedSetting): GitHubFeedSetting | string {
  const featured = featurePositions(formData, "feature:")?.map(([position, key]): [number, number] => [position, Number(key)]);
  if (!featured || featured.some(([, id]) => !Number.isInteger(id) || id <= 0)) return "Feature positions must be numbers.";
  const known = new Set(ids(formData, "known"));
  const unlisted = (list: number[]) => list.filter((id) => !known.has(id));
  const parsed = githubFeedSchema.safeParse({
    featured: orderFeatured(featured, current.featured, known),
    hidden: [...ids(formData, "hidden"), ...unlisted(current.hidden)],
    shownPrivate: [...ids(formData, "shownPrivate"), ...unlisted(current.shownPrivate)],
    showPublicEvents: formData.get("showPublicEvents") === "on",
    showPrivateEvents: formData.get("showPrivateEvents") === "on",
  });
  return parsed.success ? parsed.data : "Could not save the GitHub feed settings.";
}

/** Package choices from the form. A listed package that is not ticked is hidden; choices for packages npm didn't list are kept. */
function readPackageForm(formData: FormData, current: PackageChoice): PackageChoice | string {
  const featured = featurePositions(formData, "pkgFeature:");
  if (!featured) return "Feature positions must be numbers.";
  const known = new Set(names(formData, "knownPkg"));
  const shown = new Set(names(formData, "shownPkg"));
  const unlisted = (list: string[]) => list.filter((name) => !known.has(name));
  const parsed = sitePackagesSchema.safeParse({
    show: formData.get("showPackages") === "on",
    hidden: [...[...known].filter((name) => !shown.has(name)), ...unlisted(current.hidden)],
    featured: orderFeatured(featured.filter(([, name]) => shown.has(name)), current.featured, known),
  });
  return parsed.success ? parsed.data : "Could not save the package settings.";
}

/** A repository or Package that is no longer shown leaves the chatbot's Knowledge now. When GitHub or npm is down, the daily check does it. */
async function syncShown(kind: "repository" | "package"): Promise<void> {
  try {
    const external = await loadExternal(kind);
    await withTx((tx) => syncKnowledge(tx, kind, undefined, external));
    await invalidate(forTraining());
  } catch (error) {
    log.warn("knowledge sync after a settings change failed", { kind, error: error instanceof Error ? error.name : "unknown" });
  }
}

/** The site's repo choices: what /about shows, and the feed of every client without its own. */
export async function updateGitHubFeedAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("manageApiClients");
  if (!auth.ok) return fail(auth.error);

  // shortcut: read-then-write, so two admins saving at once keep the later save; add a version check if several people manage this.
  const next = readFeedForm(formData, await getSetting("github.feed"));
  if (typeof next === "string") return fail(next);

  await updateSetting("github.feed", next, auth.user);
  await syncShown("repository");
  // /about's GitHub section reads these settings (lib/github-feed/public.ts).
  await invalidate({ tags: [TAGS.githubFeed], paths: PUBLIC_GITHUB_PATHS });
  // Clients that follow the site show these choices on their own page.
  revalidatePath("/admin/(panel)/api-clients/[id]", "page");
  revalidatePath(PAGE_PATH);
  return done("GitHub feed saved. Callers see it on their next request.");
}

/** The site's package choices: what /about's Packages section shows. */
export async function updateSitePackagesAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("manageApiClients");
  if (!auth.ok) return fail(auth.error);

  const next = readPackageForm(formData, await getSetting("npm.packages"));
  if (typeof next === "string") return fail(next);

  await updateSetting("npm.packages", next, auth.user);
  await syncShown("package");
  await invalidate({ tags: [TAGS.npmPackages], paths: PUBLIC_GITHUB_PATHS });
  // Clients that follow the site show these choices on their own page.
  revalidatePath("/admin/(panel)/api-clients/[id]", "page");
  revalidatePath(PAGE_PATH);
  return done("Packages saved. The site shows them on its next render.");
}

// The audit row says what kind of change was made, not which repos: a config names private repos by id.
const configSummary = (config: ApiClientConfig) => ({
  repos: config.github ? "own" : "site",
  ...(config.github
    ? { hiddenRepos: config.github.hidden.length, shownPrivateRepos: config.github.shownPrivate.length, featuredRepos: config.github.featured.length }
    : {}),
  packages: config.packages.show,
  hiddenPackages: config.packages.hidden.length,
  featuredPackages: config.packages.featured,
});

/** Changes one client's config and audits it, in one transaction. `change` returns the new config, or a message to refuse. */
async function configureClient(formData: FormData, change: (config: ApiClientConfig) => ApiClientConfig | string, saved: string): Promise<ActionState> {
  const auth = await authorizeAction("manageApiClients");
  if (!auth.ok) return fail(auth.error);
  const id = String(formData.get("id") ?? "");
  if (!id) return fail("Client not found.");
  try {
    const refused = await withTx(async (tx) => {
      const row = await tx.apiClients.find(id);
      if (!row) return "Client not found.";
      const before = parseApiClientConfig(row.config);
      const next = change(before);
      if (typeof next === "string") return next;
      await tx.apiClients.setConfig(id, next);
      await audit(
        { action: "apiClient.configured", actor: auth.user, entityType: "ApiClient", entityId: id, before: configSummary(before), after: configSummary(next) },
        tx
      );
      return null;
      // Serializable: each save rewrites the whole config, so two at once must not drop one.
    }, { isolationLevel: "Serializable" });
    if (refused) return fail(refused);
    // The feed is never cached per client, so there is no public cache to clear.
    await forgetKept(TAGS.apiClients);
    revalidatePath(PAGE_PATH);
    revalidatePath(`${PAGE_PATH}/${id}`);
    return done(saved);
  } catch (error) {
    log.error("api client configure failed", { error: errorText(error) });
    return fail("Something went wrong. Please try again.");
  }
}

/** One client's repo choices. With "own choices" off it follows the site's again. */
export async function updateApiClientReposAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  if (formData.get("custom") !== "on") {
    return configureClient(formData, (config) => ({ ...config, github: null }), "This client now follows the site's repository choices.");
  }
  // Authorized before the settings read; configureClient checks again before it writes.
  const auth = await authorizeAction("manageApiClients");
  if (!auth.ok) return fail(auth.error);
  // A client without its own choices starts from the site's, which is what the form showed.
  const site = await getSetting("github.feed");
  return configureClient(
    formData,
    (config) => {
      const next = readFeedForm(formData, config.github ?? site);
      return typeof next === "string" ? next : { ...config, github: next };
    },
    "Repository choices saved. The client sees them on its next request."
  );
}

/** One client's package choices. */
export async function updateApiClientPackagesAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  return configureClient(
    formData,
    (config) => {
      const next = readPackageForm(formData, config.packages);
      return typeof next === "string" ? next : { ...config, packages: next };
    },
    "Package choices saved. The client sees them on its next request."
  );
}

/** True when the source answered just now; false for the last good copy or no copy at all. */
async function freshlyRead(read: () => Promise<{ fetchedAt: string }>): Promise<boolean> {
  try {
    return !isLastGoodCopy((await read()).fetchedAt);
  } catch {
    return false;
  }
}

/** Fetches GitHub and npm again now, not at the six-hour refresh, and says whether both answered. */
export async function refreshGitHubFeedAction(_previous: ActionState, _formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("manageApiClients");
  if (!auth.ok) return fail(auth.error);
  await invalidate({ tags: [TAGS.githubFeed, TAGS.npmPackages], paths: PUBLIC_GITHUB_PATHS });
  revalidatePath(PAGE_PATH);
  // The purge alone does not prove new data: a failed fetch serves the last good copy, which may still list a repository made private since.
  const [github, npm] = await Promise.all([freshlyRead(readGitHubSnapshot), freshlyRead(readNpmSnapshot)]);
  if (github && npm) return done("GitHub and npm data refreshed.");
  return fail(`${github ? "npm" : npm ? "GitHub" : "GitHub and npm"} did not answer, so the site still shows the older copy and asks again every five minutes. Refresh again to check.`);
}
