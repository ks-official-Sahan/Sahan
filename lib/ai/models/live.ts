import "server-only";

import { fetchLiveList, LIVE_LIST_ENDPOINTS, type LiveListResult } from "@sahan-sac/ai-core/live-models";

// A provider's live model list, read at most once per TTL (#138). The stored list
// is the cache: a page view reads one row, and calls the provider only when that
// row is older than the TTL. A provider that is off or has no credential is never
// called. A failed read keeps the built-in list and says so; it never breaks a page.

export const LIVE_LIST_TTL_MS = 6 * 60 * 60_000;

export type LiveNote = "fresh" | "stored" | "not_checked" | "unavailable";

export interface LiveModelDeps {
  read: (providerId: string) => Promise<{ models: string[] | null; modelsAt: Date | null } | null>;
  write: (providerId: string, models: string[], at: Date) => Promise<void>;
  /** The real one passes guardedFetch(savedOrigins) and the provider's credential. */
  fetch: (providerId: string, credential: string) => Promise<LiveListResult>;
  now: () => Date;
}

export interface LiveModelRequest {
  providerId: string;
  /** False when the provider is off. */
  on: boolean;
  /** The effective credential, or null when there is none. Never logged or stored. */
  credential: string | null;
}

export interface LiveModelList {
  /** The live ids, or null when there is no live list to merge. */
  live: string[] | null;
  note: LiveNote;
  checkedAt: Date | null;
}

export async function liveModelList(request: LiveModelRequest, deps: LiveModelDeps): Promise<LiveModelList> {
  if (!LIVE_LIST_ENDPOINTS[request.providerId]) return { live: null, note: "not_checked", checkedAt: null };
  const stored = await deps.read(request.providerId);
  const now = deps.now();
  if (stored?.models && stored.modelsAt && now.getTime() - stored.modelsAt.getTime() < LIVE_LIST_TTL_MS) {
    return { live: stored.models, note: "stored", checkedAt: stored.modelsAt };
  }
  if (!request.on || !request.credential) return { live: null, note: "not_checked", checkedAt: null };

  const result = await deps.fetch(request.providerId, request.credential);
  if (!result.ok) return { live: null, note: "unavailable", checkedAt: null };
  await deps.write(request.providerId, result.ids, now);
  return { live: result.ids, note: "fresh", checkedAt: now };
}
