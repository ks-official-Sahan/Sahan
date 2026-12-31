import "server-only";

import { audit } from "@/lib/admin/audit";
import { repos, withTx } from "@/lib/data";
import { getEnv } from "@/lib/env";
import { siteAlert } from "@/lib/email/templates";
import { alertDevelopersOnce } from "@/lib/health/alert-once";
import { log } from "@/lib/log";
import { accountFetch } from "@/lib/media/registry";
import { usedBytes } from "@/lib/media/storage";

import { capsOf } from "./figures";
import { measureAccounts, type MeasureDeps, type MeasuredAccounts } from "./measure";

// The real dependencies of the measuring (measure.ts). The key is read from the environment here and passed down.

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

/** Mails the developers once a month for each account near or at a cap. The email names no account: a bucket's name stays out of mail. */
async function warnNearCaps(): Promise<void> {
  const [rows, used] = await Promise.all([repos.mediaAccounts.list(), usedBytes()]);
  for (const row of rows) {
    const { state, reason } = capsOf(row, used.get(row.id) ?? 0);
    if (state === "ok") continue;
    await alertDevelopersOnce(
      `media-cap:${row.id}:${state}`,
      30 * 86_400,
      siteAlert({
        title: state === "full" ? "A media storage account is full" : "A media storage account is nearly full",
        lines: [
          `It used at least ${state === "full" ? "95%" : "80%"} of its ${reason === "credits" ? "monthly credits" : "storage"} limit.`,
          state === "full" ? "New files go to the next account in the upload order. Without one, uploads are refused." : "At 95% new files go to the next account in the upload order.",
          "The accounts and their limits are in the admin under Media.",
        ],
      }),
    );
  }
}

/** The daily run (app/api/cron/token-expiry). Null when it could not run; never throws, so the job it joins is not affected. */
export async function measureDaily(deadline: number): Promise<MeasuredAccounts | null> {
  try {
    const measured = await measureAccounts({ deadline }, measureDeps());
    await warnNearCaps();
    return measured;
  } catch (error) {
    log.error("media accounts not measured", { error: error instanceof Error ? error.name : "unknown" });
    return null;
  }
}
