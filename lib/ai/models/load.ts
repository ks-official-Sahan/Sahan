import "server-only";

import { cache } from "react";

import { providerOn } from "@sahan-sac/ai-core/config";
import { credentialFieldsOf } from "@sahan-sac/ai-core/credentials";
import { fetchLiveList, LIVE_LIST_ENDPOINTS } from "@sahan-sac/ai-core/live-models";

import { repos } from "@/lib/data";
import { guardedFetch } from "@/lib/ai/credentials/address";
import { readCredentialedEnv } from "@/lib/ai/credentials/server";
import { readSavedConfig } from "@/lib/ai/runtime";

import { liveModelList, type LiveModelList } from "./live";

// The live model list for one provider, read through the stored list (#138). The
// credential is read here, on the server, and goes only to the provider's own
// endpoint. An unreadable configuration counts as off: nothing is called.

/** When a provider's list last failed, per process. A back-off, not a record: nothing is stored. */
const failures = new Map<string, Date>();

/** A page's read of one provider's live list. Memoised per render. */
export const loadLiveModels = cache(async (providerId: string): Promise<LiveModelList> => {
  if (!Object.hasOwn(LIVE_LIST_ENDPOINTS, providerId)) return { models: null, note: "not_checked", checkedAt: null };
  const endpoint = LIVE_LIST_ENDPOINTS[providerId];
  const [credentialed, saved] = await Promise.all([readCredentialedEnv(), readSavedConfig()]);
  const env = credentialed.env as Record<string, unknown>;
  const on = saved.kind === "saved" ? providerOn(saved.saved.config, providerId) : saved.kind === "empty" ? providerOn({}, providerId) : false;
  const key = env[endpoint.keyVar];
  const addressSet = credentialFieldsOf(providerId).some((field) => field.address && typeof env[field.name] === "string" && env[field.name] !== "");
  return liveModelList(
    { providerId, on, credential: typeof key === "string" && key.length > 0 ? key : null, addressSet },
    {
      read: (id) => repos.aiProviderState.models(id),
      write: (id, models, at) => repos.aiProviderState.saveModels(id, models, at),
      fetch: (id, credential) => fetchLiveList(id, credential, guardedFetch(credentialed.savedOrigins)),
      recentFailure: (id) => failures.get(id) ?? null,
      markFailure: (id, at) => {
        failures.set(id, at);
      },
      now: () => new Date(),
    },
  );
});
