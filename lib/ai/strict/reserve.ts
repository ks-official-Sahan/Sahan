import { aiConfigSchema, type AiConfig } from "@sahan-sac/ai-core/config";
import type { AiReserve } from "@sahan-sac/ai-core/providers";
import { ceilingUse, effectiveStrict, neuronsFor, strictWindows } from "@sahan-sac/ai-core/strict-limits";

import type { AiStrictRepo, StrictReserveWindow } from "@/lib/data/ai-strict";
import { log } from "@/lib/log";

// The engine's strict-limit port (ticket #152, spec 9). Built once per request from the saved
// configuration and passed wherever recordAiRun is passed. A provider with no strict limit does no
// work and runs no query. Refused, or a throw, means the attempt is not sent (the engine moves on).
// A correction runs after the answer (`schedule`, the request's after()); if it never runs, the
// reservation stays, which only over-counts.

/** The counter row for a provider's neurons, beside its row for tokens. */
export const neuronCounter = (providerId: string) => `${providerId}:neurons`;

const NOOP_SETTLE = async () => {};

export interface StrictReserveInput {
  config: AiConfig | null;
  repo: AiStrictRepo;
  now: () => Date;
  /** Runs a task after the answer (next/server after). Default: runs it now, in the background. */
  schedule?: (task: () => Promise<unknown>) => void;
}

export function strictReserve(input: StrictReserveInput): AiReserve {
  const schedule = input.schedule ?? ((task) => void task());
  return async (call) => {
    // The adapter id is the key a provider's limits are saved under (group for Claude, Gemini and the rest).
    const providerId = call.group ?? call.provider;
    const limits = effectiveStrict(input.config?.limits?.strict?.[providerId], providerId);
    if (!limits) return { ok: true, settle: NOOP_SETTLE };
    const now = input.now();
    const amount = call.image
      ? { requests: 1, tokens: 0, input: 0, output: 0 }
      : ceilingUse({
          prompt: call.prompt,
          jsonSchema: typeof call.jsonMode === "object" ? call.jsonMode.schema : undefined,
          maxTokens: call.maxTokens,
          effort: call.effort,
        });
    if (!amount) return { ok: false };
    const windows: StrictReserveWindow[] = strictWindows(limits, now).map((w) => ({
      kind: w.kind,
      start: new Date(w.start),
      requestLimit: w.requests,
      tokenLimit: w.tokens,
      offset: w.offset,
      ...(w.unit === "neurons" ? { other: { counterId: neuronCounter(providerId), amount: neuronsFor(call.model, amount) } } : {}),
    }));
    // An image's size in tokens is unknown: a token limit cannot be checked, so the image is not sent.
    if (call.image && windows.some((w) => w.tokenLimit !== null)) return { ok: false };
    if (windows.length === 0) return { ok: true, settle: NOOP_SETTLE };
    if (!(await input.repo.reserve(providerId, windows, { requests: amount.requests, tokens: amount.tokens }, now))) return { ok: false };
    if (call.image) return { ok: true, settle: NOOP_SETTLE };
    return {
      ok: true,
      settle: async (usage) => {
        const delta = usage.inputTokens + usage.outputTokens - amount.tokens;
        const neurons = neuronsFor(call.model, { input: usage.inputTokens, output: usage.outputTokens }) - neuronsFor(call.model, amount);
        schedule(async () => {
          try {
            const at = input.now();
            const own = windows.filter((w) => !w.other);
            const other = windows.filter((w) => w.other);
            await Promise.all([
              own.length > 0 && input.repo.settle(providerId, own, delta, at),
              other.length > 0 && input.repo.settle(neuronCounter(providerId), other, neurons, at),
            ]);
          } catch (error) {
            log.warn("AI strict limit correction failed", { error: error instanceof Error ? error.name : "unknown" });
          }
        });
      },
    };
  };
}

/** The saved configuration as the port reads it (null when none or unreadable: no strict limit then). */
export function configForStrict(value: unknown): AiConfig | null {
  const parsed = aiConfigSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : null;
}

/**
 * Flags each provider that has a strict limit in the resolved configuration, so the engine refuses it
 * when no reserve port is given. No caller can drop the limit silently by forgetting the port.
 */
export function markStrict<T extends { name: string; group?: string }>(providers: readonly T[], config: AiConfig | null): Array<T & { strictLimit?: true }> {
  return providers.map((provider) => {
    const id = provider.group ?? provider.name;
    return effectiveStrict(config?.limits?.strict?.[id], id) !== null ? { ...provider, strictLimit: true as const } : provider;
  });
}

/**
 * The same providers with the strict-limited ones asked last. For a visitor's question while the database
 * rests: a strict limit is counted in the database, so such a provider is asked only when no other answered.
 * Its reservation then uses the database as always, and the limit holds. `lastResort` is what the engine
 * sorts on first (ai-core rank), ahead of the chain's own order; the array is reordered for readers.
 */
export function strictLast<T extends { strictLimit?: true }>(providers: readonly T[]): T[] {
  return [...providers.filter((provider) => !provider.strictLimit), ...providers.filter((provider) => provider.strictLimit).map((provider) => ({ ...provider, lastResort: true }))];
}
