import "server-only";

import { effectiveStrict, strictWindows, type StrictKind } from "@sahan-sac/ai-core/strict-limits";
import type { AiConfig } from "@sahan-sac/ai-core/config";

import { repos } from "@/lib/data";
import { neuronCounter } from "./reserve";

// Used counts per window for the strict-limits screen (ticket #152). No query when a provider has no
// strict limit. A read that fails shows no counts rather than failing the page.

/** Used counts per window; `neurons` is today's, for a provider limited in neurons. */
export type StrictUsed = Partial<Record<StrictKind, { requests: number; tokens: number }>> & { neurons?: number };

export async function strictUsage(providerId: string, config: AiConfig | null): Promise<StrictUsed | null> {
  const limits = effectiveStrict(config?.limits?.strict?.[providerId], providerId);
  if (!limits) return null;
  const windows = strictWindows(limits, new Date()).map((w) => ({ kind: w.kind, start: new Date(w.start), neurons: w.unit === "neurons" }));
  try {
    const [rows, neuronRows] = await Promise.all([
      repos.aiStrict.counters(providerId, windows.filter((w) => !w.neurons)),
      repos.aiStrict.counters(neuronCounter(providerId), windows.filter((w) => w.neurons)),
    ]);
    const out: StrictUsed = windows.some((w) => w.neurons) ? { neurons: neuronRows[0]?.tokens ?? 0 } : {};
    for (const row of rows) out[row.kind as StrictKind] = { requests: row.requests, tokens: row.tokens };
    return out;
  } catch {
    return null;
  }
}
