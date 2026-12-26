import { isDeepStrictEqual } from "node:util";

import type { BucketAccount } from "@sahan-sac/media-kit/accounts";
import { buildStorageAccount } from "@sahan-sac/media-kit/build-account";
import { credentialKeys, openSecretSet } from "@sahan-sac/media-kit/seal";
import { StorageError } from "@sahan-sac/media-kit/storage";
import { defaultCaps, fetchCloudinaryUsage, fetchR2AccountUsage, measureBucketStep, type BucketMeasureState } from "@sahan-sac/media-kit/usage";

import type { MediaAccountPatch, MediaAccountRepo, MediaAccountRow } from "@/lib/data/media-accounts";
import type { MediaAccount } from "@/lib/media/registry";

import { figuresOf, targetOf, type MeasureProblem, type Measurement, type MeasureState } from "./figures";

// Reads what each panel account really holds from its service, and keeps it on
// the row (spec #198, ticket #204). Pure apart from the injected store, fetch
// and clock. A run asks the service first and writes once at the end, in one
// transaction that checks nobody measured or changed the account meanwhile, so
// two runs never mix their listings. Results, audit rows and problems name
// accounts and reasons, never a value.

export interface MeasureActor {
  id: string;
  email: string;
  role: string;
}

export interface MeasureAuditEvent {
  action: "media.account.measured" | "media.account.limits";
  /** None for the daily run. */
  actor?: MeasureActor;
  entityType: "MediaAccount";
  entityId: string;
  before?: { creditCap: null };
  after?: { creditCap: number };
  meta?: Record<string, string>;
}

export interface MeasureTx extends Pick<MediaAccountRepo, "lock" | "get"> {
  update(id: string, patch: MediaAccountPatch): Promise<unknown>;
  audit(event: MeasureAuditEvent): Promise<void>;
}

export interface MeasureDeps {
  /** MEDIA_CREDENTIALS_KEY, passed in. */
  secret: string | undefined;
  /** MEDIA_CREDENTIALS_KEY_PREVIOUS, passed in: opens what a rotation has not resealed yet. */
  previousSecret?: string;
  store: Pick<MediaAccountRepo, "list" | "get"> & {
    /** One transaction: a throw inside rolls back every write in it. */
    transaction<T>(fn: (tx: MeasureTx) => Promise<T>): Promise<T>;
  };
  /** The guarded fetch for this account (registry.ts, accountFetch). */
  fetchFor(account: MediaAccount): typeof fetch;
  now(): number;
  onProblem?(info: { accountId: string; problem: string }): void;
}

export type MeasureResult =
  | { id: string; status: "measured" }
  /** A long listing: the next run goes on from where this one stopped. */
  | { id: string; status: "partial" }
  /** The last figures stand, except for "not-permitted": those are not available. */
  | { id: string; status: "failed"; problem: MeasureProblem }
  /** Another run measured the account, or someone changed it, meanwhile. Nothing was written. */
  | { id: string; status: "superseded" }
  | { id: string; status: "not-found" };

const problemOf = (error: unknown): MeasureProblem => (error instanceof StorageError ? error.kind : "unavailable");

type Listing =
  | { status: "done"; bytes: number; objects: number }
  | { status: "partial"; listing: BucketMeasureState | null }
  | { status: "failed"; problem: MeasureProblem; listing: BucketMeasureState | null };

/** One page at a time until the end or the deadline; always at least one page. */
async function listBucket(account: BucketAccount, from: BucketMeasureState | null, deadline: number, fetchFn: typeof fetch, now: () => number): Promise<Listing> {
  let listing = from;
  let mayRestart = from !== null;
  do {
    try {
      const step = await measureBucketStep(account, { maxPages: 1, state: listing ?? undefined }, fetchFn);
      if (step.status === "done") return step;
      if (step.status === "not-permitted") return { status: "failed", problem: "not-permitted", listing: null };
      listing = step.state;
    } catch (error) {
      const problem = problemOf(error);
      // A service may expire a continuation: the kept one is then dropped, once a run.
      if (problem !== "rejected" || !mayRestart) return { status: "failed", problem, listing };
      listing = null;
    }
    mayRestart = false;
  } while (now() < deadline);
  return { status: "partial", listing };
}

interface Reading {
  storage: { status: "done"; bytes: number | null; objects: number | null } | Exclude<Listing, { status: "done" }>;
  cloudinary?: NonNullable<Measurement["cloudinary"]>;
  /** Undefined: no answer. Null: no analytics token, so no figures. */
  r2?: Measurement["r2"];
  r2Problem: MeasureProblem | null;
}

const failed = (problem: MeasureProblem, listing: BucketMeasureState | null = null): Reading => ({ storage: { status: "failed", problem, listing }, r2Problem: null });

async function readService(row: MediaAccountRow, listing: BucketMeasureState | null, deadline: number, deps: MeasureDeps): Promise<Reading> {
  let secrets: Record<string, string>;
  try {
    secrets = openSecretSet(credentialKeys(deps.secret, deps.previousSecret), row.id, row.sealed);
  } catch {
    return failed("credentials", listing);
  }
  const built = buildStorageAccount({ id: row.id, provider: row.provider, settings: row.settings ?? {}, secrets, slot: 0, capBytes: null, readOnly: row.readOnly });
  if (!built.ok) return failed("credentials", listing);
  const { account } = built;
  const fetchFn = deps.fetchFor({ ...account, source: "panel" });

  if (account.provider === "cloudinary") {
    try {
      const cloudinary = await fetchCloudinaryUsage(account, fetchFn);
      return { storage: { status: "done", bytes: cloudinary.storage.used, objects: null }, cloudinary, r2Problem: null };
    } catch (error) {
      return failed(problemOf(error));
    }
  }

  const analytics = async (): Promise<Pick<Reading, "r2" | "r2Problem">> => {
    if (account.provider !== "r2" || !secrets.analyticsToken) return { r2: null, r2Problem: null };
    const at = new Date(deps.now());
    try {
      const usage = await fetchR2AccountUsage({ id: row.id, cloudflareAccountId: row.settings.accountId, token: secrets.analyticsToken }, fetchFn, at);
      return { r2: { at: at.toISOString(), ...usage }, r2Problem: null };
    } catch (error) {
      return { r2Problem: problemOf(error) };
    }
  };
  // Side by side, so a slow listing leaves the analytics their time, and the other way round.
  const [storage, r2] = await Promise.all([listBucket(account, listing, deadline, fetchFn, deps.now), analytics()]);
  return { storage, ...r2 };
}

/** Asks the service, then writes everything the answer changes, unless the row changed meanwhile. */
async function measureRow(row: MediaAccountRow, input: { deadline: number; actor?: MeasureActor }, deps: MeasureDeps): Promise<MeasureResult> {
  const { id } = row;
  const known = figuresOf(row);
  const reading = await readService(row, known.state?.listing ?? null, input.deadline, deps);
  const { storage } = reading;
  const problem = storage.status === "failed" ? storage.problem : null;
  const triedAt = new Date(deps.now());
  const target = targetOf(row.settings);

  const done = storage.status === "done";
  // "Not permitted" will not pass by itself, and an old figure would count towards the cap for ever.
  const dropped = problem === "not-permitted";
  const measurement: Measurement = {
    target,
    objects: done ? storage.objects : dropped ? null : (known.measurement?.objects ?? null),
    cloudinary: reading.cloudinary ?? known.measurement?.cloudinary ?? null,
    r2: reading.r2 === undefined ? (known.measurement?.r2 ?? null) : reading.r2,
  };
  const state: MeasureState = { target, triedAt: triedAt.toISOString(), listing: storage.status === "done" ? null : storage.listing, problem, r2Problem: reading.r2Problem };
  const patch: MediaAccountPatch = {
    measuredBytes: done ? storage.bytes : dropped ? null : known.measuredBytes,
    measuredAt: done ? triedAt : dropped ? null : known.measuredAt,
    measurement: done || known.measurement || measurement.r2 ? measurement : null,
    measurementState: state,
  };
  // Only the first figures set a cap, so one that a person clears later stays cleared.
  const creditCap = row.measurement === null && reading.cloudinary ? defaultCaps("cloudinary", reading.cloudinary.credits.limit).creditCap : null;

  const status = done ? "measured" : storage.status;
  const written = await deps.store.transaction(async (tx) => {
    const now = (await tx.lock(id)) ? await tx.get(id) : null;
    if (!now || now.sealed !== row.sealed || targetOf(now.settings) !== target || !isDeepStrictEqual(now.measurementState, row.measurementState)) return false;
    const setsCap = creditCap !== null && now.creditCap === null;
    await tx.update(id, setsCap ? { ...patch, creditCap } : patch);
    const about = { ...(input.actor ? { actor: input.actor } : {}), entityType: "MediaAccount" as const, entityId: id };
    if (input.actor) await tx.audit({ action: "media.account.measured", ...about, meta: { result: status, ...(problem ? { problem } : {}) } });
    if (setsCap) await tx.audit({ action: "media.account.limits", ...about, before: { creditCap: null }, after: { creditCap }, meta: { from: "reported by Cloudinary" } });
    return true;
  });
  if (!written) return { id, status: "superseded" };
  if (problem) deps.onProblem?.({ accountId: id, problem });
  if (reading.r2Problem) deps.onProblem?.({ accountId: id, problem: `analytics: ${reading.r2Problem}` });
  return problem ? { id, status: "failed", problem } : { id, status: done ? "measured" : "partial" };
}

/** "Measure now": one account, for at most about `budgetMs` and the answer it is waiting for. */
export async function measureAccount(input: { id: string; actor: MeasureActor; budgetMs: number }, deps: MeasureDeps): Promise<MeasureResult> {
  const row = await deps.store.get(input.id);
  if (!row) return { id: input.id, status: "not-found" };
  return measureRow(row, { deadline: deps.now() + input.budgetMs, actor: input.actor }, deps);
}

/** A daily run that is repeated (a retry) does not ask the services again this soon. */
const FRESH_MS = 6 * 3_600_000;

export interface MeasuredAccounts {
  measured: number;
  partial: number;
  failed: number;
  /** Not reached before the deadline: the next run starts with them. */
  waiting: number;
}

/**
 * The daily run. No request starts after `deadline`; the last one may take 30 s
 * more at worst. Each account gets an equal part of the time that is left, and
 * long listings go last, so they get what the others did not need.
 */
export async function measureAccounts(input: { deadline: number }, deps: MeasureDeps): Promise<MeasuredAccounts> {
  const result: MeasuredAccounts = { measured: 0, partial: 0, failed: 0, waiting: 0 };
  const due = (await deps.store.list())
    .map((row) => {
      const { state } = figuresOf(row);
      return { row, listing: Boolean(state?.listing), triedAt: state ? Date.parse(state.triedAt) : 0 };
    })
    .filter(({ listing, triedAt }) => listing || deps.now() - triedAt >= FRESH_MS)
    .sort((a, b) => Number(a.listing) - Number(b.listing) || a.triedAt - b.triedAt);
  for (const [index, { row }] of due.entries()) {
    const now = deps.now();
    if (now >= input.deadline) {
      result.waiting = due.length - index;
      break;
    }
    try {
      const { status } = await measureRow(row, { deadline: now + (input.deadline - now) / (due.length - index) }, deps);
      if (status === "measured" || status === "partial" || status === "failed") result[status] += 1;
    } catch (error) {
      result.failed += 1;
      deps.onProblem?.({ accountId: row.id, problem: error instanceof Error ? error.name : "unknown" });
    }
  }
  return result;
}
