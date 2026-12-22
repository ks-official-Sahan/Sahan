import "server-only";

import type { AiConfig } from "@sahan-sac/ai-core/config";

import { repos } from "@/lib/data";
import type { AiStrictRepo } from "@/lib/data/ai-strict";

import { readCredentialedEnv } from "./credentials/server";
import { readSavedConfig } from "./runtime";

// What the Voyage client (lib/chatbot/voyage/client.ts) needs from this app. It is here because a
// chat request imports that client, and nothing under lib/chatbot may import the database.

export interface VoyageDeps {
  /** The key, and the saved configuration (null when it could not be read: then nothing is sent). */
  access: () => Promise<{ key: string | null; config: AiConfig | null }>;
  strict: AiStrictRepo;
  fetch: typeof fetch;
  now: () => Date;
}

export const voyageDeps: VoyageDeps = {
  async access() {
    const [{ env }, read] = await Promise.all([readCredentialedEnv(), readSavedConfig()]);
    return { key: env.VOYAGE_API_KEY || null, config: read.kind === "unreadable" ? null : read.kind === "saved" ? read.saved.config : {} };
  },
  strict: repos.aiStrict,
  fetch: (input, init) => fetch(input, init),
  now: () => new Date(),
};
