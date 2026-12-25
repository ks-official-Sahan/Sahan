import "server-only";

import { cache } from "react";

import { repos } from "@/lib/data";
import { getEnv } from "@/lib/env";
import { log } from "@/lib/log";

import { createAddressCheck } from "./address";
import { applySavedCredentials, type CredentialedEnv, type SavedRowInput } from "./runtime-env";

// The saved credentials as the AI runtime reads them: the rows once per render, and
// the environment with the saved sets applied. Imports no auth code (see deps.ts).

const addressCheck = createAddressCheck();

/** Used by the saves (deps.ts) and by the runtime: one memo of passed addresses per process. */
export const addressCheckForSaves = addressCheck;

/** The database read, once per render. A failure is null, never an error page: the environment then stands. */
export const readCredentialRows = cache(async () => {
  try {
    return await repos.aiCredentials.list();
  } catch (error) {
    log.error("saved credentials could not be read", { error: error instanceof Error ? error.name : "unknown" });
    return null;
  }
});

/** The environment with these saved rows applied. Null rows (the read failed): the environment stands. */
export async function credentialedEnvFrom(rows: readonly SavedRowInput[] | null): Promise<CredentialedEnv> {
  const env = getEnv();
  if (!rows) return { env, savedOrigins: new Set(), saved: new Set(), unreadable: [], refused: [], keyProblem: null };
  return applySavedCredentials(env, { secret: env.AI_CREDENTIALS_KEY, previousSecret: env.AI_CREDENTIALS_KEY_PREVIOUS, rows, addressCheck });
}

/** The environment with saved credentials applied, and the fetch guard's saved origins. Read once per render. */
export const readCredentialedEnv = cache(async (): Promise<CredentialedEnv> => credentialedEnvFrom(await readCredentialRows()));
