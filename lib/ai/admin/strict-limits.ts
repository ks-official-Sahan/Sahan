import { BUILTIN_ADAPTERS } from "@sahan-sac/ai-core/adapters";
import { SEARCH_PROVIDER_IDS } from "@sahan-sac/ai-core/credentials";
import { aiConfigSchema, type AiConfig } from "@sahan-sac/ai-core/config";
import { checkStrictSave, strictLimitsSchema, type StrictLimits } from "@sahan-sac/ai-core/strict-limits";

import type { ProviderSwitchDeps, SwitchActor } from "./providers";

// Strict limits per provider (ticket #152, spec 9). A developer (manageAiProviders) with the MFA window
// saves them; the MFA window is checked first, so a refused request reads and writes nothing. Voyage's
// total is required and within its free allowance (checkStrictSave). The saved version and its audit
// row commit together, as for the provider switch.

export interface StrictLimitsInput {
  actor: SwitchActor;
  providerId: string;
  limits: unknown;
  expectedVersion: number;
}

export type StrictLimitsResult =
  | { ok: true; changed: boolean; version: number }
  | { ok: false; error: "step_up_needed" | "session_ended" | "unknown_provider" | "invalid" | "total_required" | "above_allowance" | "stale" | "unreadable" };

export async function setStrictLimits(input: StrictLimitsInput, deps: ProviderSwitchDeps): Promise<StrictLimitsResult> {
  const check = await deps.requireStepUp(input.actor);
  if (!check.ok) return { ok: false, error: check.error };
  const known = BUILTIN_ADAPTERS.some((adapter) => adapter.id === input.providerId) || (SEARCH_PROVIDER_IDS as readonly string[]).includes(input.providerId);
  if (!known) return { ok: false, error: "unknown_provider" };
  const parsed = strictLimitsSchema.safeParse(input.limits);
  if (!parsed.success) return { ok: false, error: "invalid" };
  if (parsed.data.dailyNeurons !== undefined && input.providerId !== "cloudflare") return { ok: false, error: "invalid" };
  const next = cleanStrict(parsed.data);
  const refusal = checkStrictSave(input.providerId, next);
  if (refusal) return { ok: false, error: refusal };

  const stored = await deps.read();
  const currentVersion = stored?.version ?? 0;
  if (currentVersion !== input.expectedVersion) return { ok: false, error: "stale" };
  const config = aiConfigSchema.safeParse(stored?.config ?? {});
  if (!config.success) return { ok: false, error: "unreadable" };

  const current = config.data.limits?.strict?.[input.providerId];
  if (JSON.stringify(current ?? null) === JSON.stringify(next ?? null)) return { ok: true, changed: false, version: currentVersion };

  const version = currentVersion + 1;
  const path = `limits.strict.${input.providerId}`;
  const outcome = await deps.save({
    version,
    config: withStrict(config.data, input.providerId, next),
    summary: `${input.providerId} strict limits changed`,
    actor: input.actor,
    event: {
      action: "ai.limits.strict",
      actor: { id: input.actor.id, email: input.actor.email, role: input.actor.role },
      entityType: "AiConfigVersion",
      entityId: String(version),
      meta: { version, paths: [path] },
    },
  });
  if (!outcome.ok) return { ok: false, error: "stale" };
  return { ok: true, changed: true, version };
}

/** Only the windows and fields that carry a value; an empty window is dropped. */
function cleanStrict(value: StrictLimits): StrictLimits {
  const out: StrictLimits = {};
  for (const kind of ["minute", "day", "month", "total"] as const) {
    const pair = value[kind];
    if (!pair) continue;
    const clean = Object.fromEntries(Object.entries(pair).filter(([, v]) => v !== undefined));
    if (Object.keys(clean).length > 0) out[kind] = clean;
  }
  if (value.usedElsewhere !== undefined) out.usedElsewhere = value.usedElsewhere;
  if (value.dailyNeurons !== undefined) out.dailyNeurons = value.dailyNeurons;
  return out;
}

function withStrict(config: AiConfig, providerId: string, next: StrictLimits): AiConfig {
  const strict = { ...(config.limits?.strict ?? {}) };
  if (Object.keys(next).length === 0) delete strict[providerId];
  else strict[providerId] = next;
  const { strict: _previous, ...rest } = config.limits ?? {};
  return { ...config, limits: Object.keys(strict).length === 0 ? rest : { ...rest, strict } };
}
