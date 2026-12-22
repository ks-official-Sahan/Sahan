import "server-only";

import { BUILTIN_ADAPTERS } from "@sahan-sac/ai-core/adapters";
import { checkCredential, credentialFieldsOf } from "@sahan-sac/ai-core/credentials";

import { audit } from "@/lib/admin/audit";
import { requireStepUp } from "@/lib/auth/step-up";
import { repos, withTx } from "@/lib/data";
import { getEnv } from "@/lib/env";

import { guardedFetch } from "./address";
import { addressCheckForSaves } from "./server";
import type { CredentialDeps, CredentialStore } from "./core";
import type { ReencryptDeps } from "../admin/reencrypt";

// The real dependencies of the saved credentials for the actions (core.ts): the
// database, the MFA window, the free key check and the address check. Kept apart
// from server.ts, which the AI runtime imports, so the runtime never pulls in auth.
// The key is read from the environment here and passed down; nothing below reads env.

export const SEARCH_LABELS: Readonly<Record<string, string>> = { voyage: "Voyage" };

export function providerLabel(providerId: string): string | null {
  return BUILTIN_ADAPTERS.find((adapter) => adapter.id === providerId)?.label ?? SEARCH_LABELS[providerId] ?? null;
}

const store: CredentialStore = {
  get: async (providerId) => repos.aiCredentials.get(providerId),
  transaction: (fn) =>
    withTx(async (tx) =>
      fn({
        put: (providerId, row) => tx.aiCredentials.put({ providerId, ...row }),
        remove: (providerId) => tx.aiCredentials.remove(providerId),
        audit: async (event) => {
          await audit(event as Parameters<typeof audit>[0], tx);
        },
      }),
    ),
};

/** The key check runs with a plain fetch: the vendor's own host, never a saved address (core.ts). */
export function credentialDeps(): CredentialDeps {
  const env = getEnv();
  return {
    secret: env.AI_CREDENTIALS_KEY,
    previousSecret: env.AI_CREDENTIALS_KEY_PREVIOUS,
    requireStepUp: (actor) => requireStepUp({ id: actor.id, sid: actor.sid }) as ReturnType<CredentialDeps["requireStepUp"]>,
    store,
    check: (providerId, values) => checkCredential(providerId, values, guardedFetch(new Set())),
    assertAddress: (raw) => addressCheckForSaves(raw),
    labelOf: providerLabel,
    environmentConfigured: (providerId) => credentialFieldsOf(providerId).filter((field) => field.required).every((field) => Boolean((env as Record<string, unknown>)[field.name])),
  };
}

/** The real dependencies of Re-encrypt (lib/ai/admin/reencrypt.ts): the same keys, MFA window and transaction. */
export function reencryptDeps(): ReencryptDeps {
  const env = getEnv();
  return {
    secret: env.AI_CREDENTIALS_KEY,
    previousSecret: env.AI_CREDENTIALS_KEY_PREVIOUS,
    requireStepUp: (actor) => requireStepUp({ id: actor.id, sid: actor.sid }) as ReturnType<ReencryptDeps["requireStepUp"]>,
    store: {
      transaction: (fn) =>
        withTx((tx) =>
          fn({
            list: () => tx.aiCredentials.list(),
            replaceSealed: (providerId, expected, sealed) => tx.aiCredentials.replaceSealed(providerId, expected, sealed),
            audit: async (event) => {
              await audit(event as Parameters<typeof audit>[0], tx);
            },
          }),
        ),
    },
  };
}
