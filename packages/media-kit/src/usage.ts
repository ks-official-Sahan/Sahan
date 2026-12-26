import type { BucketAccount, CloudinaryAccount, StorageProvider } from "./accounts";
import { listObjects, probeBucket, type FetchFn } from "./bucket";
import { classifyFailure, StorageError, type FailureKind } from "./storage";

// What an account really holds and how close it is to its caps: Cloudinary's
// usage report, a bucket's listing added up in steps, Cloudflare's R2
// analytics, and the pure cap rules over those numbers.
//
// A figure the service did not give is null, never 0. Errors carry no cause
// and no text from the service, because either could echo a credential (fetch
// quotes a header it refuses, value included).

const TIMEOUT_MS = 10_000;

type Json = Record<string, unknown>;
const record = (value: unknown): Json => (value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {});
const amount = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null);
const text = (value: unknown): string | null => (typeof value === "string" && value ? value : null);

/** The status and body of one call; a StorageError only when no answer came. */
async function send(accountId: string, service: string, url: string, init: RequestInit, fetchFn: FetchFn): Promise<{ ok: boolean; status: number; body: string }> {
  try {
    const response = await fetchFn(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    return { ok: response.ok, status: response.status, body: await response.text() };
  } catch {
    throw new StorageError("unavailable", `${service} did not answer for ${accountId}`, { accountId });
  }
}

function parseObject(accountId: string, service: string, body: string): Json {
  try {
    const parsed: unknown = JSON.parse(body);
    if (parsed !== null && typeof parsed === "object") return record(parsed);
  } catch {
    // Reported below without the parser's message, which quotes the body.
  }
  throw new StorageError("unavailable", `${service} sent an unreadable answer for ${accountId}`, { accountId });
}

export interface UsageFigure {
  used: number | null;
  /** Null when the plan reports none (a limit of 0 counts as none). */
  limit: number | null;
}

/** Cloudinary's own plan figures; storage and bandwidth in bytes. */
export interface CloudinaryUsage {
  plan: string | null;
  lastUpdated: string | null;
  storage: UsageFigure;
  bandwidth: UsageFigure;
  transformations: UsageFigure;
  objects: UsageFigure;
  credits: UsageFigure;
}

/**
 * The usage report (Admin API: GET usage). It counts against the hourly Admin
 * API limit (500 on the free plan), so keep the result; never call it per page view.
 */
export async function fetchCloudinaryUsage(account: Pick<CloudinaryAccount, "id" | "cloudName" | "apiKey" | "apiSecret">, fetchFn: FetchFn = fetch): Promise<CloudinaryUsage> {
  const authorization = `Basic ${Buffer.from(`${account.apiKey}:${account.apiSecret}`).toString("base64")}`;
  const url = `https://api.cloudinary.com/v1_1/${encodeURIComponent(account.cloudName)}/usage`;
  const { ok, status, body } = await send(account.id, "cloudinary", url, { headers: { authorization } }, fetchFn);
  if (!ok) throw new StorageError(classifyFailure("cloudinary", status, body), `cloudinary usage for ${account.id} failed with ${status}`, { status, accountId: account.id });
  const report = parseObject(account.id, "cloudinary", body);
  const figure = (name: string): UsageFigure => {
    const { usage, limit } = record(report[name]);
    return { used: amount(usage), limit: amount(limit) || null };
  };
  return {
    plan: text(report.plan),
    lastUpdated: text(report.last_updated),
    storage: figure("storage"),
    bandwidth: figure("bandwidth"),
    transformations: figure("transformations"),
    objects: figure("objects"),
    credits: figure("credits"),
  };
}

/** Where a measurement stopped. Plain JSON, so it can be stored between runs. */
export interface BucketMeasureState {
  continuationToken: string;
  bytes: number;
  objects: number;
}

export type BucketMeasureResult =
  | { status: "partial"; state: BucketMeasureState }
  | { status: "done"; bytes: number; objects: number }
  /** The key works but may not list the bucket: show "Not available", never 0. */
  | { status: "not-permitted" };

/**
 * Adds up at most `maxPages` listing pages (1000 objects each), from the start
 * or from the `state` of an earlier step. On a StorageError the earlier state
 * is still good to retry; start over if it is refused as "rejected", since a
 * service may expire a continuation token.
 */
export async function measureBucketStep(account: BucketAccount, input: { maxPages: number; state?: BucketMeasureState }, fetchFn: FetchFn = fetch): Promise<BucketMeasureResult> {
  const { maxPages, state } = input;
  if (!Number.isInteger(maxPages) || maxPages < 1) throw new StorageError("rejected", "maxPages must be a whole number of at least 1.", { accountId: account.id });
  const unreadable = () => new StorageError("unavailable", `${account.id} sent an unreadable listing`, { accountId: account.id });

  // parseObjectListing reads any other 200 body as an empty last page, which
  // would pass for a finished total, so the raw page is checked here.
  let complete = true;
  const checkedFetch: FetchFn = async (url, init) => {
    const response = await fetchFn(url, init);
    if (!response.ok) return response;
    const body = await response.text();
    complete = /<ListBucketResult[\s>]/.test(body) && (!/<IsTruncated>true</.test(body) || /<NextContinuationToken>[^<]/.test(body));
    return new Response(body, { status: response.status });
  };

  let { bytes, objects } = state ?? { bytes: 0, objects: 0 };
  let continuationToken = state?.continuationToken;
  try {
    for (let read = 0; read < maxPages; read += 1) {
      const listing = await listObjects(account, { continuationToken }, checkedFetch);
      for (const object of listing.objects) bytes += object.bytes;
      objects += listing.objects.length;
      if (!complete || !Number.isFinite(bytes)) throw unreadable();
      if (!listing.nextToken) return { status: "done", bytes, objects };
      if (listing.nextToken === continuationToken) throw unreadable();
      continuationToken = listing.nextToken;
    }
  } catch (error) {
    if (!(error instanceof StorageError)) throw unreadable();
    if (error.kind === "auth" && (await probeBucket(account, fetchFn)) === "no-list-permission") return { status: "not-permitted" };
    throw new StorageError(error.kind, error.message, { status: error.status, accountId: account.id });
  }
  return { status: "partial", state: { continuationToken: continuationToken as string, bytes, objects } };
}

/** Account-wide R2 figures. For guidance only: Cloudflare says its analytics are not billing figures. */
export interface R2AccountUsage {
  /** Objects plus their metadata, over every bucket. Null when not reported. */
  storage: { bytes: number; objects: number } | null;
  /** Requests since the start of the month (UTC). `unknown` holds action types not in Cloudflare's price list. */
  operations: { classA: number; classB: number; free: number; unknown: number } | null;
}

// https://developers.cloudflare.com/r2/pricing/
const R2_ACTIONS: ReadonlyMap<unknown, "classA" | "classB" | "free"> = new Map([
  ...(
    "ListBuckets PutBucket ListObjects PutObject CopyObject CompleteMultipartUpload CreateMultipartUpload LifecycleStorageTierTransition " +
    "ListMultipartUploads UploadPart UploadPartCopy ListParts PutBucketEncryption PutBucketCors PutBucketLifecycleConfiguration"
  ).split(" ").map((name) => [name, "classA"] as const),
  ..."HeadBucket HeadObject GetObject UsageSummary GetBucketEncryption GetBucketLocation GetBucketCors GetBucketLifecycleConfiguration".split(" ").map((name) => [name, "classB"] as const),
  ..."DeleteObject DeleteBucket AbortMultipartUpload".split(" ").map((name) => [name, "free"] as const),
]);

const ROW_LIMIT = 10_000;
// shortcut: a bucket with no storage sample in this window is left out. Widen it (31 days at most) if idle buckets
// go missing; a wider window also keeps counting deleted buckets for longer.
const STORAGE_WINDOW_MS = 2 * 24 * 60 * 60 * 1000;

// `string!` in lower case is how Cloudflare's R2 examples declare it.
const R2_QUERY = `query R2AccountUsage($accountTag: string!, $monthStart: Time, $storageSince: Time, $now: Time) {
  viewer {
    accounts(filter: { accountTag: $accountTag }) {
      r2StorageAdaptiveGroups(limit: ${ROW_LIMIT}, filter: { datetime_geq: $storageSince, datetime_leq: $now }, orderBy: [datetime_DESC]) {
        max { objectCount payloadSize metadataSize }
        dimensions { bucketName datetime }
      }
      r2OperationsAdaptiveGroups(limit: ${ROW_LIMIT}, filter: { datetime_geq: $monthStart, datetime_leq: $now }) {
        sum { requests }
        dimensions { actionType }
      }
    }
  }
}`;

/** The kind of a GraphQL error by its message, since it can arrive with HTTP 200. */
function graphqlFailure(messages: string): FailureKind {
  if (/unauthorized|not authorized|authenticat|does not have access/i.test(messages)) return "auth";
  if (/rate limit|too many|excessive resources/i.test(messages)) return "rate-limited";
  if (/try again|internal server error/i.test(messages)) return "unavailable";
  return "rejected";
}

/** Rows of a dataset, or null when it is missing or cut off at the row limit. */
const rows = (value: unknown): Json[] | null => (Array.isArray(value) && value.length < ROW_LIMIT ? value.map(record) : null);

function latestStorage(groups: Json[] | null): R2AccountUsage["storage"] {
  if (!groups?.length) return null;
  const seen = new Set<unknown>();
  const total = { bytes: 0, objects: 0 };
  for (const group of groups) {
    const { bucketName } = record(group.dimensions);
    // Newest first, so the first row of a bucket is its latest value.
    if (seen.has(bucketName)) continue;
    seen.add(bucketName);
    const max = record(group.max);
    const [payload, metadata, objects] = [amount(max.payloadSize), amount(max.metadataSize), amount(max.objectCount)];
    if (payload === null || metadata === null || objects === null) return null;
    total.bytes += payload + metadata;
    total.objects += objects;
  }
  return total;
}

function operationsByClass(groups: Json[] | null): R2AccountUsage["operations"] {
  if (!groups) return null;
  const total = { classA: 0, classB: 0, free: 0, unknown: 0 };
  for (const group of groups) {
    const requests = amount(record(group.sum).requests);
    if (requests === null) return null;
    total[R2_ACTIONS.get(record(group.dimensions).actionType) ?? "unknown"] += requests;
  }
  return total;
}

/**
 * Storage and this month's operations over a whole Cloudflare account, from
 * the GraphQL Analytics API. These are NOT billing figures; label them so.
 * The token needs Account > Account Analytics > Read
 * (https://developers.cloudflare.com/analytics/graphql-api/getting-started/authentication/api-token-auth/).
 */
export async function fetchR2AccountUsage(
  /** `id` is the Media account, for error messages; `cloudflareAccountId` is Cloudflare's 32-character id. */
  account: { id: string; cloudflareAccountId: string; token: string },
  fetchFn: FetchFn = fetch,
  now = new Date()
): Promise<R2AccountUsage> {
  const variables = {
    accountTag: account.cloudflareAccountId,
    monthStart: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString(),
    storageSince: new Date(now.getTime() - STORAGE_WINDOW_MS).toISOString(),
    now: now.toISOString(),
  };
  const init = {
    method: "POST",
    headers: { authorization: `Bearer ${account.token}`, "content-type": "application/json" },
    body: JSON.stringify({ query: R2_QUERY, variables }),
  };
  const { ok, status, body } = await send(account.id, "cloudflare analytics", "https://api.cloudflare.com/client/v4/graphql", init, fetchFn);
  const failure = (kind: FailureKind) => new StorageError(kind, `cloudflare analytics for ${account.id} failed (${kind}, status ${status})`, { status, accountId: account.id });
  if (!ok) throw failure(classifyFailure("r2", status, body));

  const { data, errors } = parseObject(account.id, "cloudflare analytics", body);
  if (Array.isArray(errors) ? errors.length > 0 : errors) throw failure(graphqlFailure(JSON.stringify(errors)));
  const accounts = record(record(data).viewer).accounts;
  if (!Array.isArray(accounts)) throw failure("unavailable");
  // No row for the account means the token cannot see it.
  if (accounts.length === 0) throw failure("auth");
  const found = record(accounts[0]);
  return { storage: latestStorage(rows(found.r2StorageAdaptiveGroups)), operations: operationsByClass(rows(found.r2OperationsAdaptiveGroups)) };
}

/**
 * The caps a new account starts with. R2's free 10 GB is counted in decimal
 * gigabytes (1000^3), as in Cloudflare's pricing example (100,000 objects of
 * 100 KB are 10 GB). MEDIA_ACCOUNT_<n>_CAP_GB uses 1024^3, which would allow
 * 7% more than the free allowance.
 */
export function defaultCaps(provider: StorageProvider, reportedCreditLimit: number | null = null): { capBytes: number | null; creditCap: number | null } {
  return { capBytes: provider === "r2" ? 10 * 1000 ** 3 : null, creditCap: provider === "cloudinary" ? reportedCreditLimit : null };
}

export interface CapInput {
  recordedBytes: number;
  measuredBytes: number | null;
  capBytes: number | null;
  creditsUsed: number | null;
  creditCap: number | null;
  /** Size of the file about to be stored; it counts towards "full" only. */
  newFileBytes?: number;
}

export interface CapVerdict {
  state: "ok" | "warning" | "full";
  /** The cap behind the state; storage when both are. */
  reason: "storage" | "credits" | null;
  /** The larger of recorded and measured storage. */
  usedBytes: number;
  /** A credit cap is set but the service reports no credits, so it is not enforced: say so. */
  creditsUnknown: boolean;
}

const WARNING_AT = 0.8;
const FULL_AT = 0.95;

/** How close an account is to its caps. New files skip a "full" one. Pure. */
export function evaluateCaps(input: CapInput): CapVerdict {
  const { capBytes, creditCap, creditsUsed } = input;
  const usedBytes = Math.max(input.recordedBytes, input.measuredBytes ?? 0);
  const reaches = (used: number | null, cap: number | null, share: number) => used !== null && cap !== null && (cap <= 0 || used / cap >= share);
  const verdict = (state: CapVerdict["state"], reason: CapVerdict["reason"]): CapVerdict => ({ state, reason, usedBytes, creditsUnknown: creditCap !== null && creditsUsed === null });

  if (reaches(usedBytes + Math.max(0, input.newFileBytes ?? 0), capBytes, FULL_AT)) return verdict("full", "storage");
  if (reaches(creditsUsed, creditCap, FULL_AT)) return verdict("full", "credits");
  if (reaches(usedBytes, capBytes, WARNING_AT)) return verdict("warning", "storage");
  if (reaches(creditsUsed, creditCap, WARNING_AT)) return verdict("warning", "credits");
  return verdict("ok", null);
}
