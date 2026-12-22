import "server-only";

import { LIVE_LIST_ENDPOINTS, type LiveListResult } from "@sahan-sac/ai-core/live-models";

// A provider's live model list, read at most once per TTL (#138). The stored list
// is the cache: a page view reads one row, and calls the provider only when that
// row is older than the TTL. A failed read is remembered for a short back-off, so
// a page does not wait for the provider again on every view. A provider that is off
// or has no credential is never called. A stored list older than the TTL is still
// shown, with its date, when the provider cannot be read. A saved address means the
// key would go to that address, not to the provider's default: no list is read.

export const LIVE_LIST_TTL_MS = 6 * 60 * 60_000;
export const LIVE_LIST_FAILURE_BACKOFF_MS = 5 * 60_000;

/** fresh: read now. stored: within the TTL. stale: an older stored list, shown with its date. */
export type LiveNote = "fresh" | "stored" | "stale" | "address" | "not_checked" | "unavailable";

export interface StoredModels {
  models: Array<{ id: string; label: string }> | null;
  modelsAt: Date | null;
}

export interface LiveModelDeps {
  read: (providerId: string) => Promise<StoredModels | null>;
  write: (providerId: string, models: Array<{ id: string; label: string }>, at: Date) => Promise<void>;
  /** The real one passes guardedFetch(savedOrigins) and the provider's credential. */
  fetch: (providerId: string, credential: string) => Promise<LiveListResult>;
  /** When the last failed read happened, or null. Kept in memory by the app. */
  recentFailure: (providerId: string) => Date | null;
  markFailure: (providerId: string, at: Date) => void;
  now: () => Date;
}

export interface LiveModelRequest {
  providerId: string;
  /** False when the provider is off. */
  on: boolean;
  /** The effective credential, or null when there is none. Never logged or stored. */
  credential: string | null;
  /** A saved address is set: the key would not go to the provider's own host, so nothing is read. */
  addressSet: boolean;
}

export interface LiveModelList {
  /** The models to merge with the built-in list, or null when there is none to show. */
  models: Array<{ id: string; label: string }> | null;
  note: LiveNote;
  checkedAt: Date | null;
}

const NONE: LiveModelList = { models: null, note: "not_checked", checkedAt: null };

export async function liveModelList(request: LiveModelRequest, deps: LiveModelDeps): Promise<LiveModelList> {
  const { providerId } = request;
  if (!Object.hasOwn(LIVE_LIST_ENDPOINTS, providerId)) return NONE;
  if (request.addressSet) return { models: null, note: "address", checkedAt: null };

  const stored = await deps.read(providerId);
  const now = deps.now();
  const hasStored = Boolean(stored?.models && stored.modelsAt);
  if (hasStored && now.getTime() - stored!.modelsAt!.getTime() < LIVE_LIST_TTL_MS) {
    return { models: stored!.models, note: "stored", checkedAt: stored!.modelsAt };
  }
  const older = (): LiveModelList =>
    hasStored ? { models: stored!.models, note: "stale", checkedAt: stored!.modelsAt } : { models: null, note: "unavailable", checkedAt: null };

  if (!request.on || !request.credential) return hasStored ? older() : NONE;
  const failed = deps.recentFailure(providerId);
  if (failed && now.getTime() - failed.getTime() < LIVE_LIST_FAILURE_BACKOFF_MS) return older();

  const result = await deps.fetch(providerId, request.credential);
  if (!result.ok) {
    deps.markFailure(providerId, now);
    return older();
  }
  await deps.write(providerId, result.models, now);
  return { models: result.models, note: "fresh", checkedAt: now };
}
