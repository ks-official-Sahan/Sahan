import { aiConfigSchema, type AiConfig } from "@sahan-sac/ai-core/config";
import type { AiReserve } from "@sahan-sac/ai-core/providers";
import { ceilingUse, effectiveStrict, strictWindows } from "@sahan-sac/ai-core/strict-limits";

import type { AiStrictRepo, StrictReserveWindow } from "@/lib/data/ai-strict";

// The engine's strict-limit port (ticket #152, spec 9). Built once per request from the saved
// configuration and passed wherever recordAiRun is passed. A provider with no strict limit does no
// work and runs no query. Refused, or a throw, means the attempt is not sent (the engine moves on).

const NOOP_SETTLE = async () => {};

export function strictReserve(input: { config: AiConfig | null; repo: AiStrictRepo; now: () => Date }): AiReserve {
  return async (call) => {
    // The adapter id is the key a provider's limits are saved under (group for Claude, Gemini and the rest).
    const providerId = call.group ?? call.provider;
    const limits = effectiveStrict(input.config?.limits?.strict?.[providerId], providerId);
    if (!limits) return { ok: true, settle: NOOP_SETTLE };
    const now = input.now();
    const amount = ceilingUse({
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
    }));
    if (windows.length === 0) return { ok: true, settle: NOOP_SETTLE };
    if (!(await input.repo.reserve(providerId, windows, amount, now))) return { ok: false };
    return {
      ok: true,
      settle: (usage) => input.repo.settle(providerId, windows, usage.inputTokens + usage.outputTokens - amount.tokens, input.now()),
    };
  };
}

/** The saved configuration as the port reads it (null when none or unreadable: no strict limit then). */
export function configForStrict(value: unknown): AiConfig | null {
  const parsed = aiConfigSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : null;
}
