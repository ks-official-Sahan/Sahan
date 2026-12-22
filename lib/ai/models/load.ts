import "server-only";

import { cache } from "react";

import { providerOn } from "@sahan-sac/ai-core/config";
import { fetchLiveList, LIVE_LIST_ENDPOINTS } from "@sahan-sac/ai-core/live-models";

import { repos } from "@/lib/data";
import { guardedFetch } from "@/lib/ai/credentials/address";
import { readCredentialedEnv } from "@/lib/ai/credentials/server";
import { readSavedConfig } from "@/lib/ai/runtime";

import { liveModelList, type LiveModelList } from "./live";

// The live model list for one provider, read through the stored list (#138). The
// credential is read here, on the server, and goes only to the provider's own
// endpoint. An unreadable configuration counts as off: nothing is called.

/** A page's read of one provider's live list. Memoised per render. */
export const loadLiveModels = cache(async (providerId: string): Promise<LiveModelList> => {
  const endpoint = LIVE_LIST_ENDPOINTS[providerId];
  if (!endpoint) return { live: null, note: "not_checked", checkedAt: null };
  const [credentialed, saved] = await Promise.all([readCredentialedEnv(), readSavedConfig()]);
  const on = saved.kind === "saved" ? providerOn(saved.saved.config, providerId) : saved.kind === "empty" ? providerOn({}, providerId) : false;
  const key = credentialed.env[endpoint.keyVar];
  return liveModelList(
    { providerId, on, credential: typeof key === "string" && key.length > 0 ? key : null },
    {
      read: (id) => repos.aiProviderState.models(id),
      write: (id, models, at) => repos.aiProviderState.saveModels(id, models, at),
      fetch: (id, credential) => fetchLiveList(id, credential, guardedFetch(credentialed.savedOrigins)),
      now: () => new Date(),
    },
  );
});
