import "server-only";

import { audit } from "@/lib/admin/audit";
import { requireStepUp } from "@/lib/auth/step-up";
import { withTx } from "@/lib/data";

import type { ChainDeps } from "./chains";
import { dropMediaAccounts } from "./storage";

// The real dependencies of saveUploadChain (chains.ts).
export const chainDeps: ChainDeps = {
  requireStepUp: (actor) => requireStepUp({ id: actor.id, sid: actor.sid }),
  transaction: (fn) =>
    withTx((tx) =>
      fn({
        accountIds: async () => (await tx.mediaAccounts.list()).map((account) => account.id),
        replace: tx.mediaUploadChains.replace,
        audit: (event) => audit(event, tx),
      }),
    ),
  dropAccounts: dropMediaAccounts,
};
