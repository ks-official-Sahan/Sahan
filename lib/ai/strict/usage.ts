import "server-only";

import { effectiveStrict, strictWindows, type StrictKind } from "@sahan-sac/ai-core/strict-limits";
import type { AiConfig } from "@sahan-sac/ai-core/config";

import { repos } from "@/lib/data";

// Used counts per window for the strict-limits screen (ticket #152). No query when a provider has no
// strict limit. A read that fails shows no counts rather than failing the page.

export async function strictUsage(providerId: string, config: AiConfig | null): Promise<Partial<Record<StrictKind, { requests: number; tokens: number }>> | null> {
  const limits = effectiveStrict(config?.limits?.strict?.[providerId], providerId);
  if (!limits) return null;
  const windows = strictWindows(limits, new Date()).map((w) => ({ kind: w.kind, start: new Date(w.start) }));
  try {
    const rows = await repos.aiStrict.counters(providerId, windows);
    const out: Partial<Record<StrictKind, { requests: number; tokens: number }>> = {};
    for (const row of rows) out[row.kind as StrictKind] = { requests: row.requests, tokens: row.tokens };
    return out;
  } catch {
    return null;
  }
}
