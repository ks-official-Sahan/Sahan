import "server-only";

import { sharedAiHealth } from "@sahan-sac/ai-core/providers";

import { recordAiRun } from "@/lib/ai/activity/record";
import { loadAiRuntime } from "@/lib/ai/runtime";
import { knowledgeReader } from "@/lib/data/knowledge-reader";
import { log } from "@/lib/log";
import { siteUrl } from "@/lib/site-url";

import type { ProposeDeps } from "./propose";

/** The live AI setup for both uses: the Providers allowed for chat messages, and the public Knowledge. */
export async function proposeDeps(): Promise<ProposeDeps> {
  const [runtime, url] = await Promise.all([loadAiRuntime("chat"), siteUrl()]);
  return {
    providers: runtime.providers,
    reader: knowledgeReader,
    siteHostname: new URL(url).hostname,
    health: sharedAiHealth,
    logger: log,
    record: recordAiRun,
    reserve: runtime.reserve,
  };
}
