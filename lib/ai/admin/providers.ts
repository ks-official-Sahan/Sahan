import "server-only";

import { BUILTIN_ADAPTERS } from "@sahan-sac/ai-core/adapters";
import { SEARCH_PROVIDER_IDS } from "@sahan-sac/ai-core/credentials";
import { aiConfigSchema, providerOn, type AiConfig } from "@sahan-sac/ai-core/config";

// Switching one provider on or off (spec section 6, #135). The core takes its
// dependencies last, so tests use fakes; the action passes the real ones. The
// MFA window is checked first, so a refused request reads and writes nothing.

export interface SwitchActor {
  id: string;
  email: string;
  /** Goes on the audit row, so audit() does not look it up on a second connection inside the transaction. */
  role: string;
  sid: string;
}

export interface SwitchInput {
  actor: SwitchActor;
  providerId: string;
  enabled: boolean;
  /** The version the caller was looking at (0 when nothing is saved). */
  expectedVersion: number;
}

export interface StoredConfig {
  version: number;
  config: unknown;
}

export interface SaveRow {
  version: number;
  config: AiConfig;
  summary: string;
  actor: SwitchActor;
  event: { action: string; actor: { id: string; email: string; role: string }; entityType: string; entityId: string; meta: { version: number; paths: string[] } };
}

export interface ProviderSwitchDeps {
  requireStepUp: (actor: { id: string; sid: string }) => Promise<{ ok: true } | { ok: false; error: "step_up_needed" | "session_ended" }>;
  /** The newest saved version, or null before the first save. */
  read: () => Promise<StoredConfig | null>;
  /** Inserts the version and its audit row in one transaction. `taken` when another save took the version first. */
  save: (row: SaveRow) => Promise<{ ok: true } | { ok: false; error: "taken" }>;
}

export type SwitchResult =
  | { ok: true; changed: boolean; version: number }
  | { ok: false; error: "step_up_needed" | "session_ended" | "unknown_provider" | "stale" | "unreadable" };

export async function setProviderEnabled(input: SwitchInput, deps: ProviderSwitchDeps): Promise<SwitchResult> {
  const check = await deps.requireStepUp(input.actor);
  if (!check.ok) return { ok: false, error: check.error };
  const known = BUILTIN_ADAPTERS.some((adapter) => adapter.id === input.providerId) || (SEARCH_PROVIDER_IDS as readonly string[]).includes(input.providerId);
  if (!known) return { ok: false, error: "unknown_provider" };

  const stored = await deps.read();
  const currentVersion = stored?.version ?? 0;
  if (currentVersion !== input.expectedVersion) return { ok: false, error: "stale" };
  const parsed = aiConfigSchema.safeParse(stored?.config ?? {});
  if (!parsed.success) return { ok: false, error: "unreadable" };

  const config = parsed.data;
  const wasOn = providerOn(config, input.providerId);
  if (wasOn === input.enabled) return { ok: true, changed: false, version: currentVersion };

  const next = withSwitch(config, input.providerId, input.enabled);
  const version = currentVersion + 1;
  const path = `providers.${input.providerId}.enabled`;
  const outcome = await deps.save({
    version,
    config: next,
    summary: `${input.providerId} ${input.enabled ? "switched on" : "switched off"}`,
    actor: input.actor,
    event: {
      action: "ai.provider.switched",
      actor: { id: input.actor.id, email: input.actor.email, role: input.actor.role },
      entityType: "AiConfigVersion",
      entityId: String(version),
      meta: { version, paths: [path] },
    },
  });
  if (!outcome.ok) return { ok: false, error: "stale" };
  return { ok: true, changed: true, version };
}

/** Sparse: a switch at its default is removed; unknown keys stay as they were. */
function withSwitch(config: AiConfig, id: string, enabled: boolean): AiConfig {
  const providers = { ...(config.providers ?? {}) };
  const { enabled: _previous, ...rest } = providers[id] ?? {};
  // Stored only when it differs from the default (on, or off for Voyage).
  const defaultOn = providerOn({}, id);
  if (enabled === defaultOn && Object.keys(rest).length === 0) {
    delete providers[id];
  } else {
    providers[id] = enabled === defaultOn ? rest : { ...rest, enabled };
  }
  if (Object.keys(providers).length === 0) {
    const { providers: _empty, ...rest } = config;
    return rest;
  }
  return { ...config, providers };
}
