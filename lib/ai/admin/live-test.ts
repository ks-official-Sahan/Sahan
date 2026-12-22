import type { AiRunReport, AiAttempt } from "@sahan-sac/ai-core/providers";
import type { ProviderCheck } from "@sahan-sac/ai-core/adapters";

// The live test's rules (ticket #139). The Check button and the server action use
// this one module: a provider that is off or not allowed to cost money is refused
// before any call, and a paid call needs the confirmation the server itself checks.

export type LiveTestRefusal = "off" | "needs_paid_use" | "costs_money";

export function liveTestGate(input: { on: boolean; paid: boolean; paidAllowed: boolean; confirmed: boolean }): { ok: true } | { ok: false; error: LiveTestRefusal } {
  if (!input.on) return { ok: false, error: "off" };
  if (input.paid && !input.paidAllowed) return { ok: false, error: "needs_paid_use" };
  if (input.paid && !input.confirmed) return { ok: false, error: "costs_money" };
  return { ok: true };
}

/** The request-log entry for one live test: provider, model and class only, never a message or a key. */
export function reportForCheck(result: ProviderCheck, purpose: string, model?: string): AiRunReport {
  const attempt: AiAttempt = {
    provider: result.provider ?? result.id,
    group: result.id.replace(/^chain:/, ""),
    ok: result.ok,
    ms: result.ms,
    ...(result.errorClass ? { errorClass: result.errorClass } : {}),
    ...(model ? { model } : {}),
  };
  const attempts: AiAttempt[] = result.attempts
    ? result.attempts.map((each) => ({ provider: each.provider, group: each.provider, ok: each.ok, ms: 0, ...(each.errorClass ? { errorClass: each.errorClass } : {}) }))
    : [attempt];
  return { purpose, promptChars: 0, attempts };
}
