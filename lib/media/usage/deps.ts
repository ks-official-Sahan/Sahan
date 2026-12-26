import "server-only";

import { storageAccountsFromEnv } from "@sahan-sac/media-kit/accounts";

import { audit } from "@/lib/admin/audit";
import { repos, withTx } from "@/lib/data";
import { getEnv } from "@/lib/env";
import { log } from "@/lib/log";
import { accountFetch } from "@/lib/media/registry";

import { measureAccounts, type MeasureDeps, type MeasuredAccounts } from "./measure";
import { usageView, type AccountUsage } from "./view";

// The real dependencies of the measuring (measure.ts) and of the pages' figures
// (view.ts). The key is read from the environment here and passed down.

export function measureDeps(): MeasureDeps {
  const env = getEnv();
  return {
    secret: env.MEDIA_CREDENTIALS_KEY,
    previousSecret: env.MEDIA_CREDENTIALS_KEY_PREVIOUS,
    store: {
      list: () => repos.mediaAccounts.list(),
      get: (id) => repos.mediaAccounts.get(id),
      transaction: (fn) =>
        withTx((tx) =>
          fn({
            lock: (id) => tx.mediaAccounts.lock(id),
            get: (id) => tx.mediaAccounts.get(id),
            update: (id, patch) => tx.mediaAccounts.update(id, patch),
            audit: async (event) => {
              await audit(event, tx);
            },
          }),
        ),
    },
    fetchFor: (account) => accountFetch(account),
    now: Date.now,
    onProblem: (info) => log.warn("media account not measured", info),
  };
}

/** The daily run (app/api/cron/token-expiry). Null when it could not run; never throws, so the job it joins is not affected. */
export async function measureDaily(deadline: number): Promise<MeasuredAccounts | null> {
  try {
    return await measureAccounts({ deadline }, measureDeps());
  } catch (error) {
    log.error("media accounts not measured", { error: error instanceof Error ? error.name : "unknown" });
    return null;
  }
}

/** Every Media account's figures for the pages, from the database only: two queries, and no service is asked. */
export async function readMediaUsage(): Promise<AccountUsage[]> {
  const [rows, recorded] = await Promise.all([repos.mediaAccounts.list(), repos.media.bytesByAccount()]);
  return usageView({ rows, environment: storageAccountsFromEnv(process.env).accounts, recorded });
}
