import "server-only";

import { storageAccountsFromEnv } from "@sahan-sac/media-kit/accounts";

import { audit } from "@/lib/admin/audit";
import { addressCheckForSaves } from "@/lib/ai/credentials/server";
import { requireStepUp } from "@/lib/auth/step-up";
import { repos, withTx } from "@/lib/data";
import { getEnv } from "@/lib/env";
import { siteOriginsFromEnv } from "@/lib/site/active-url";

import { appendToMainUploadChain } from "../chains";
import { accountFetch } from "../registry";
import { testConnection } from "./connection-test";
import type { AccountDeps } from "./core";

/** The real dependencies of the account core (core.ts). The keys are read from the environment here and passed down. */
export function accountDeps(): AccountDeps {
  const env = getEnv();
  return {
    secret: env.MEDIA_CREDENTIALS_KEY,
    previousSecret: env.MEDIA_CREDENTIALS_KEY_PREVIOUS,
    requireStepUp: (actor) => requireStepUp({ id: actor.id, sid: actor.sid }) as ReturnType<AccountDeps["requireStepUp"]>,
    store: {
      get: (id) => repos.mediaAccounts.get(id),
      transaction: (fn) =>
        withTx((tx) =>
          fn({
            accounts: tx.mediaAccounts,
            chains: tx.mediaUploadChains,
            joinMainChain: (id, actor) => appendToMainUploadChain(tx, id, actor),
            audit: async (event) => {
              await audit(event as Parameters<typeof audit>[0], tx);
            },
          }),
        ),
    },
    // "panel": also an imported account's addresses go through the guarded fetch.
    test: (account) => testConnection(account, { fetchFn: accountFetch({ ...account, source: "panel" }), siteOrigin: siteOriginsFromEnv()[0] }),
    assertAddress: addressCheckForSaves,
    environment: storageAccountsFromEnv(process.env).accounts,
  };
}
