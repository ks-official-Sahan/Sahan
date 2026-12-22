import { sharedAiHealth, type AiHealth, type AiProvider, type AiRecorder, type AiReserve } from "@sahan-sac/ai-core/providers";

import type { BlogSiteProfile } from "./prompts";

// What every blog generator takes: the provider chain (injected, so tests use
// fakes and never touch the network) and, optionally, shared provider health.

export interface BlogAiDeps {
  providers: readonly AiProvider[];
  /** Cooldowns and latency learned across requests; a fresh one per call when omitted. */
  health?: AiHealth;
  /** How the full-post and SEO prompts describe the site and which paths they may link to. */
  site?: BlogSiteProfile;
  /** The host's request log; every model call reports here, cancelled attempts included. */
  record?: AiRecorder;
  /** Strict limits: reserves each attempt before it is sent (ticket #152). */
  reserve?: AiReserve;
}

export type AiHelperFailure = { ok: false; error: string };

/** The blog chain the host resolved for this request (lib/ai/runtime), sharing process-wide health. */
export function realBlogDeps(providers: readonly AiProvider[], site?: BlogSiteProfile, record?: AiRecorder, reserve?: AiReserve): BlogAiDeps {
  return { providers, health: sharedAiHealth, site, record, reserve };
}
