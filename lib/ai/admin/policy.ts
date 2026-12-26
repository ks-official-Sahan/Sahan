import { BUILTIN_ADAPTERS } from "@sahan-sac/ai-core/adapters";
import { aiConfigSchema, type AiConfig } from "@sahan-sac/ai-core/config";

import type { ProviderSwitchDeps, SaveRow, SwitchActor } from "./providers";

// A developer's paid-use or prompt-training answer for one provider (ticket #139,
// spec 6 and 11). The MFA window is checked first, so a refused request reads and
// writes nothing. `value: null` removes the saved answer, so the environment applies
// again. Like the other config saves, the version and its audit row commit together.

export type PolicyField = "paidUse" | "promptTraining";
/** The saved answer as the controls show it; "environment" when none is saved. */
export type PolicyAnswer = "environment" | "allowed" | "blocked";

export function policyAnswer(value: boolean | undefined): PolicyAnswer {
  return value === undefined ? "environment" : value ? "allowed" : "blocked";
}

export interface PolicyInput {
  actor: SwitchActor;
  providerId: string;
  field: PolicyField;
  value: boolean | null;
  expectedVersion: number;
}

export type PolicyResult =
  | { ok: true; changed: boolean; version: number }
  | { ok: false; error: "step_up_needed" | "session_ended" | "unknown_provider" | "stale" | "unreadable" };

export type PolicyDeps = ProviderSwitchDeps;

export async function setProviderPolicy(input: PolicyInput, deps: PolicyDeps): Promise<PolicyResult> {
  const check = await deps.requireStepUp(input.actor);
  if (!check.ok) return { ok: false, error: check.error };
  if (!BUILTIN_ADAPTERS.some((adapter) => adapter.id === input.providerId)) return { ok: false, error: "unknown_provider" };

  const stored = await deps.read();
  const currentVersion = stored?.version ?? 0;
  if (currentVersion !== input.expectedVersion) return { ok: false, error: "stale" };
  const parsed = aiConfigSchema.safeParse(stored?.config ?? {});
  if (!parsed.success) return { ok: false, error: "unreadable" };

  const current = parsed.data.providers?.[input.providerId]?.[input.field];
  if (current === input.value || (current === undefined && input.value === null)) return { ok: true, changed: false, version: currentVersion };

  const next = withField(parsed.data, input.providerId, input.field, input.value);
  const version = currentVersion + 1;
  const path = `providers.${input.providerId}.${input.field}`;
  const outcome = await deps.save({
    version,
    config: next,
    summary: `${input.providerId} ${input.field === "paidUse" ? "paid use" : "prompt training"} ${input.value === null ? "follows the environment" : input.value ? "allowed" : "not allowed"}`,
    actor: input.actor,
    event: {
      action: "ai.provider.policy",
      actor: { id: input.actor.id, email: input.actor.email, role: input.actor.role },
      entityType: "AiConfigVersion",
      entityId: String(version),
      meta: { version, paths: [path] },
    },
  } satisfies SaveRow);
  if (!outcome.ok) return { ok: false, error: "stale" };
  return { ok: true, changed: true, version };
}

/** Sparse: removing the answer drops its key; other fields and unknown keys stay as they were. */
function withField(config: AiConfig, id: string, field: PolicyField, value: boolean | null): AiConfig {
  const providers = { ...(config.providers ?? {}) };
  const { [field]: _previous, ...rest } = providers[id] ?? {};
  const entry = value === null ? rest : { ...rest, [field]: value };
  if (Object.keys(entry).length === 0) delete providers[id];
  else providers[id] = entry;
  if (Object.keys(providers).length === 0) {
    const { providers: _empty, ...others } = config;
    return others;
  }
  return { ...config, providers };
}
