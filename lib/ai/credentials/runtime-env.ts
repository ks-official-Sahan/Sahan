import { applySavedSet } from "@sahan-sac/ai-core/credentials";
import { credentialKeyProblem, credentialKeys, type CredentialKeyProblem } from "@sahan-sac/ai-core/seal";
import type { AiEnv } from "@sahan-sac/ai-core/env";

import { openAll } from "./core";

// The environment with saved credentials applied (spec 5.1). A saved set replaces
// its provider's environment fields completely. One that does not open, or whose
// saved address fails the check, is dropped: the environment's set stands for that
// provider. Pure: the address check is passed in.

export interface SavedRowInput {
  providerId: string;
  sealed: string;
}

export interface CredentialedEnv {
  env: AiEnv;
  /** Origins of saved addresses in use; the fetch guard refuses redirects from these. */
  savedOrigins: Set<string>;
  /** Providers whose saved set is in use (the environment's set is replaced for them). */
  saved: Set<string>;
  unreadable: string[];
  refused: string[];
  keyProblem: CredentialKeyProblem | null;
}

export async function applySavedCredentials(
  env: AiEnv,
  input: { secret: string | undefined; previousSecret?: string; rows: readonly SavedRowInput[]; addressCheck: (raw: string) => Promise<void> },
): Promise<CredentialedEnv> {
  const keyProblem = credentialKeyProblem(input.secret);
  // Without a usable key every saved set is unreadable; with none saved, nothing is.
  if (keyProblem) return { env, savedOrigins: new Set(), saved: new Set(), unreadable: input.rows.map((row) => row.providerId), refused: [], keyProblem };
  const opened = openAll(credentialKeys(input.secret, input.previousSecret), input.rows);
  let next = env;
  const savedOrigins = new Set<string>();
  const refused: string[] = [];
  const saved = new Set<string>();
  for (const [providerId, values] of Object.entries(opened.values)) {
    const addresses = Object.values(values).filter((value) => /^https?:\/\//i.test(value));
    try {
      for (const address of addresses) await input.addressCheck(address);
    } catch {
      refused.push(providerId);
      continue;
    }
    for (const address of addresses) savedOrigins.add(new URL(address).origin);
    next = applySavedSet(next, providerId, values);
    saved.add(providerId);
  }
  return { env: next, savedOrigins, saved, unreadable: opened.unreadable, refused, keyProblem: null };
}
