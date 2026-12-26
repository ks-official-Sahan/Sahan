import "server-only";

import type { CloudinaryAccount, StorageAccount } from "@sahan-sac/media-kit/accounts";
import { CloudinaryClient } from "@sahan-sac/media-kit/cloudinary";

import { kv } from "@/lib/cache/redis";
import { repos } from "@/lib/data";
import type { MediaProvider } from "@/lib/data/media";
import { getEnv } from "@/lib/env";
import { log } from "@/lib/log";

import { accountById, registryReader, type MediaAccount, type MediaRegistry } from "./registry";
import { chainsApply, limitsOf, mayTakeFiles, orderUploads, type UploadChains, type UploadLimit, type UploadLimits, type UploadType } from "./upload-chain";
import { overCapAccounts, type CapsRow } from "./usage/figures";

// The app's view of its Media accounts (registry.ts): the ones saved in the
// panel and the ones in the environment, kept briefly per server instance and
// dropped by dropMediaAccounts() after a change. Two pieces of shared state choose where a new upload
// goes, both cheap to read on every upload:
// - full marks: one KV key holding { accountId: expiresAt }, set when an
//   account answers "full" so the next uploads skip it for a while;
// - recorded usage: one grouped sum of stored sizes per account, cached
//   briefly, checked against each account's soft cap.

const FULL_KEY = "media:full";
const USAGE_TTL_MS = 5 * 60_000;

/** How long a "full" answer keeps an account out of new uploads. */
function fullTtlMs(): number {
  const seconds = Number(process.env.MEDIA_FULL_TTL_S);
  return Number.isFinite(seconds) && seconds >= 60 ? seconds * 1000 : 6 * 3_600_000;
}

/** The rows behind the kept registry: the caps count their measured figures. */
let panelRows = new Map<string, CapsRow>();

const reader = registryReader({
  load: async () => {
    const env = getEnv();
    const rows = await repos.mediaAccounts.list();
    panelRows = new Map(rows.map((row) => [row.id, row]));
    return { rows, secret: env.MEDIA_CREDENTIALS_KEY, previousSecret: env.MEDIA_CREDENTIALS_KEY_PREVIOUS };
  },
  env: process.env,
  onUnreadable: (error) => log.warn("media accounts could not be read; using the environment's", { error: error instanceof Error ? error.name : "unknown" }),
});

/** Short enough to see a new account, long enough that a purge of many files reads once. */
const MISS_MAX_AGE_MS = 2_000;

let loggedProblems = "";

/** Every Media account, the ones new files may go to, and what was wrong. Never throws for a bad account. */
export async function mediaStorage(maxAgeMs?: number): Promise<MediaRegistry> {
  const registry = await reader.read(maxAgeMs);
  // The registry is read again and again; a problem is logged when it changes.
  const problems = registry.problems.join("\n");
  if (problems !== loggedProblems) {
    loggedProblems = problems;
    for (const problem of registry.problems) log.warn("media storage", { problem });
  }
  return registry;
}

/** Call after any change to a Media account or an Upload chain, so this server uses it at once. */
export function dropMediaAccounts(): void {
  reader.drop();
  chains = null;
}

const CHAINS_TTL_MS = 30_000;
let chains: { at: number; value: Promise<UploadChains> } | null = null;

/** The saved Upload chains, kept as long as the accounts are. Throws when they cannot be read: an upload never guesses another order. */
function uploadChains(now = Date.now()): Promise<UploadChains> {
  if (!chains || now - chains.at > CHAINS_TTL_MS) {
    const value = repos.mediaUploadChains.list().then((rows) => Object.fromEntries(rows.map((row) => [row.type, row.accountIds])) as UploadChains);
    chains = { at: now, value };
    value.catch(() => {
      if (chains?.value === value) chains = null;
    });
  }
  return chains.value;
}

export async function findAccount(id: string): Promise<MediaAccount | null> {
  const find = async (maxAgeMs?: number) => accountById(await mediaStorage(maxAgeMs), id);
  // Another server may have just saved it: accept only a fresh copy before giving up.
  return (await find()) ?? find(MISS_MAX_AGE_MS);
}

/** A new client each time: it holds nothing but the credentials, so a changed key is used at once. */
export function cloudinaryFor(account: CloudinaryAccount): CloudinaryClient {
  return new CloudinaryClient({
    cloudName: account.cloudName,
    apiKey: account.apiKey,
    apiSecret: account.apiSecret,
    onWarn: (message, meta) => log.warn(message, { ...(meta ?? {}), accountId: account.id }),
  });
}

export function isBucket(account: MediaAccount): account is Exclude<MediaAccount, { provider: "cloudinary" }> {
  return account.provider !== "cloudinary";
}

/** The MediaAsset provider value for an account. */
export function providerOf(account: StorageAccount): MediaProvider {
  return account.provider === "cloudinary" ? "CLOUDINARY" : account.provider === "s3" ? "S3" : "R2";
}

async function readFull(): Promise<Record<string, number>> {
  const marks = await kv.get<Record<string, number>>(FULL_KEY).catch(() => null);
  return marks && typeof marks === "object" ? marks : {};
}

/** Account ids currently marked full. */
export async function fullAccounts(now = Date.now()): Promise<Set<string>> {
  const marks = await readFull();
  return new Set(Object.entries(marks).flatMap(([id, until]) => (typeof until === "number" && until > now ? [id] : [])));
}

/** Keeps `account` out of new uploads for MEDIA_FULL_TTL_S (default 6 h). */
export async function markFull(account: StorageAccount, now = Date.now()): Promise<void> {
  const ttl = fullTtlMs();
  const live = Object.fromEntries(Object.entries(await readFull()).filter(([, until]) => typeof until === "number" && until > now));
  live[account.id] = now + ttl;
  await kv.set(FULL_KEY, live, { ttlSeconds: Math.ceil(ttl / 1000) }).catch(() => {});
  log.warn("media account marked full", { accountId: account.id, hours: Math.round(ttl / 3_600_000) });
}

let usage: { at: number; value: Promise<Map<string, number>> } | null = null;

/** Bytes recorded per account; one grouped query, shared for USAGE_TTL_MS. */
export function usedBytes(now = Date.now()): Promise<Map<string, number>> {
  if (!usage || now - usage.at > USAGE_TTL_MS) {
    const value = repos.media.bytesByAccount().then((sums) => new Map(Object.entries(sums)));
    usage = { at: now, value };
    // A failed read is not kept: the next upload asks again.
    value.catch(() => {
      if (usage?.value === value) usage = null;
    });
  }
  return usage.value;
}

/** Drops the cached usage so the next pick sees an upload or delete at once. */
export function forgetUsage(): void {
  usage = null;
}

/** Why some accounts cannot take a file of this size. The usage query runs only when one has a soft cap. */
export async function uploadLimits(accounts: readonly MediaAccount[], sizeBytes: number): Promise<UploadLimits> {
  const capped = accounts.some((account) => account.capBytes !== null);
  const [full, used] = await Promise.all([fullAccounts(), capped ? usedBytes().catch(() => new Map<string, number>()) : new Map<string, number>()]);
  return { ...overCapAccounts(accounts, panelRows, used, sizeBytes), ...limitsOf(accounts, sizeBytes, { full, usedBytes: used }) };
}

/**
 * Where a new file of this type and size may go, best first: the type's Upload
 * chain (upload-chain.ts) without the accounts that cannot take it. Empty when the
 * chain has none left; another chain is never used instead.
 */
export async function candidatesFor(type: UploadType, sizeBytes: number, skip: readonly string[] = []): Promise<MediaAccount[]> {
  const { uploads } = await mediaStorage();
  const ordered = orderUploads(type, uploads, chainsApply(uploads) ? await uploadChains() : {});
  const limits = await uploadLimits(ordered, sizeBytes);
  return ordered.filter((account) => mayTakeFiles(account.id, limits) && !skip.includes(account.id));
}

/** The account a person chose for one file, in a chain or not, or why it cannot take the file. */
export async function chosenAccount(id: string, sizeBytes: number): Promise<{ account: MediaAccount } | { refused: UploadLimit | "not-available" }> {
  const find = async (maxAgeMs?: number) => (await mediaStorage(maxAgeMs)).uploads.find((each) => each.id === id);
  const account = (await find()) ?? (await find(MISS_MAX_AGE_MS));
  if (!account) return { refused: "not-available" };
  const limit = (await uploadLimits([account], sizeBytes))[id];
  return limit ? { refused: limit } : { account };
}

/** The accounts a person may choose for an upload: id and name, nothing else. An Environment account has no name but its id. */
export async function uploadChoices(): Promise<Array<{ id: string; name: string }>> {
  const uploads = (await mediaStorage()).uploads.filter((account) => !account.readOnly);
  const names = new Map(chainsApply(uploads) ? (await repos.mediaAccounts.list()).map((row) => [row.id, row.name]) : []);
  return uploads.map(({ id }) => ({ id, name: names.get(id) ?? id }));
}
