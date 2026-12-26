import { BUILTIN_ADAPTERS } from "@sahan-sac/ai-core/adapters";
import { builtInModels, isSafeModelId } from "@sahan-sac/ai-core/catalog";
import { aiConfigSchema, changedPrices, priceOf, type AiConfig } from "@sahan-sac/ai-core/config";
import { limitSetSchema, METRICS, PERIODS, type LimitSet, type LimitsConfig, type Period } from "@sahan-sac/ai-core/limits";

import type { SaveRow, StoredConfig, SwitchActor } from "./providers";

// Usage limits per provider and per model (ticket #142, spec 9). The MFA window is
// checked first for a provider limit, so a refused request reads and writes nothing.
// A model limit needs no MFA window. An empty set removes the saved limit. The saved
// version and its audit row commit together. The permission is checked by the action.

/** Providers: developers (`manageAiProviders`). Models: super admins too (`manageAi`). */
export const LIMIT_PERMISSIONS = { provider: "manageAiProviders", model: "manageAi" } as const;

export interface LimitStore {
  /** The newest saved version, or null before the first save. */
  read: () => Promise<StoredConfig | null>;
  /** Inserts the version and its audit row in one transaction. */
  save: (row: SaveRow) => Promise<{ ok: true } | { ok: false; error: "taken" }>;
}

export type StepUp = (actor: { id: string; sid: string }) => Promise<{ ok: true } | { ok: false; error: "step_up_needed" | "session_ended" }>;

interface LimitInput {
  actor: SwitchActor;
  limits: unknown;
  expectedVersion: number;
  /** Whether the environment allows paid use: a cost limit needs prices, and paid use changes the free tiers' prices. */
  envPaid: boolean;
}

export interface ProviderLimitsInput extends LimitInput {
  providerId: string;
}

export interface ModelLimitsInput extends LimitInput {
  providerId: string;
  model: string;
}

export type LimitError = "step_up_needed" | "session_ended" | "unknown_provider" | "invalid_model" | "invalid" | "cost_needs_price" | "above_provider" | "stale" | "unreadable";
export type LimitResult = { ok: true; changed: boolean; version: number } | { ok: false; error: LimitError };

export async function setProviderLimits(input: ProviderLimitsInput, deps: LimitStore & { requireStepUp: StepUp }): Promise<LimitResult> {
  const check = await deps.requireStepUp(input.actor);
  if (!check.ok) return { ok: false, error: check.error };
  if (!BUILTIN_ADAPTERS.some((adapter) => adapter.id === input.providerId)) return { ok: false, error: "unknown_provider" };
  return commit({ ...input, kind: "provider", model: null }, deps);
}

export async function setModelLimits(input: ModelLimitsInput, deps: LimitStore): Promise<LimitResult> {
  if (!BUILTIN_ADAPTERS.some((adapter) => adapter.id === input.providerId)) return { ok: false, error: "unknown_provider" };
  if (!isSafeModelId(input.model)) return { ok: false, error: "invalid_model" };
  return commit({ ...input, kind: "model", model: input.model }, deps);
}

type Target = (LimitInput & { providerId: string; kind: "provider"; model: null }) | (LimitInput & { providerId: string; kind: "model"; model: string });

async function commit(input: Target, deps: LimitStore): Promise<LimitResult> {
  const set = cleanSet(input.limits);
  if (!set) return { ok: false, error: "invalid" };

  const stored = await deps.read();
  const currentVersion = stored?.version ?? 0;
  if (currentVersion !== input.expectedVersion) return { ok: false, error: "stale" };
  const parsed = aiConfigSchema.safeParse(stored?.config ?? {});
  if (!parsed.success) return { ok: false, error: "unreadable" };
  const config = parsed.data;

  const current = input.kind === "provider" ? config.limits?.providers?.[input.providerId] : config.limits?.models?.[input.providerId]?.[input.model!];
  if (canonical(current) === canonical(set)) return { ok: true, changed: false, version: currentVersion };

  if (usesCost(set) && !costKnown(input, config)) return { ok: false, error: "cost_needs_price" };
  if (input.kind === "model" && exceedsProvider(set, config.limits?.providers?.[input.providerId])) return { ok: false, error: "above_provider" };

  const version = currentVersion + 1;
  const path = input.kind === "provider" ? `limits.providers.${input.providerId}` : `limits.models.${input.providerId}.${input.model}`;
  const outcome = await deps.save({
    version,
    config: withLimit(config, input, set),
    summary: `${input.kind === "provider" ? input.providerId : `${input.providerId} ${input.model}`} limits ${set ? "changed" : "removed"}`,
    actor: input.actor,
    event: {
      action: input.kind === "provider" ? "ai.limits.provider" : "ai.limits.model",
      actor: { id: input.actor.id, email: input.actor.email, role: input.actor.role },
      entityType: "AiConfigVersion",
      entityId: String(version),
      meta: { version, paths: [path] },
    },
  });
  if (!outcome.ok) return { ok: false, error: "stale" };
  return { ok: true, changed: true, version };
}

/** A clean set: only periods and metrics with a value. Null when the input is not a valid limit set. */
function cleanSet(value: unknown): LimitSet | null {
  const parsed = limitSetSchema.safeParse(value);
  if (!parsed.success) return null;
  const set: LimitSet = {};
  for (const period of PERIODS) {
    const values = parsed.data[period];
    const clean = Object.fromEntries(METRICS.flatMap((metric) => (values?.[metric] === undefined ? [] : [[metric, values[metric]]])));
    if (Object.keys(clean).length > 0) set[period] = clean;
  }
  return set;
}

function usesCost(set: LimitSet): boolean {
  return PERIODS.some((period) => set[period]?.cost !== undefined);
}

function costKnown(input: Target, config: AiConfig): boolean {
  return costAvailable(config, input.providerId, input.kind === "model" ? input.model : null, input.envPaid);
}

/**
 * Whether a cost limit can be set: a model needs its own known price; a provider needs one for every
 * built-in model and every model with a changed price. Unknown is never zero. The page uses this too.
 */
export function costAvailable(config: AiConfig, providerId: string, model: string | null, envPaid: boolean): boolean {
  const price = priceOf(config, providerId, envPaid);
  if (model !== null) return price(model) !== null;
  const models = new Set([...builtInModels(providerId).map((m) => m.id), ...Object.keys(changedPrices(config, providerId))]);
  return models.size > 0 && [...models].every((id) => price(id) !== null);
}

/** A model's limit never sits above its provider's for the same period and metric. Other combinations are not compared. */
export function exceedsProvider(model: LimitSet, provider: LimitSet | undefined): boolean {
  if (!provider) return false;
  return PERIODS.some((period) => METRICS.some((metric) => {
    const cap = provider[period]?.[metric];
    const wanted = model[period]?.[metric];
    return cap !== undefined && wanted !== undefined && wanted > cap;
  }));
}

function canonical(set: LimitSet | undefined): string {
  return JSON.stringify(PERIODS.map((period: Period) => METRICS.map((metric) => set?.[period]?.[metric] ?? null)));
}

/** Sparse: an empty set drops its key, then empty maps drop too; other keys stay as they were. */
function withLimit(config: AiConfig, input: Target, set: LimitSet): AiConfig {
  const limits: LimitsConfig = { ...(config.limits ?? {}) };
  if (input.kind === "provider") {
    const providers = { ...(limits.providers ?? {}) };
    if (Object.keys(set).length === 0) delete providers[input.providerId];
    else providers[input.providerId] = set;
    limits.providers = providers;
  } else {
    const models = { ...(limits.models ?? {}) };
    const forProvider = { ...(models[input.providerId] ?? {}) };
    if (Object.keys(set).length === 0) delete forProvider[input.model];
    else forProvider[input.model] = set;
    if (Object.keys(forProvider).length === 0) delete models[input.providerId];
    else models[input.providerId] = forProvider;
    limits.models = models;
  }
  const { providers, models, ...others } = limits;
  // The other keys (the strict limits) are not this save's to change.
  const pruned: LimitsConfig = { ...others };
  if (Object.keys(providers ?? {}).length > 0) pruned.providers = providers;
  if (Object.keys(models ?? {}).length > 0) pruned.models = models;
  const { limits: _previous, ...rest } = config;
  return Object.keys(pruned).length === 0 ? rest : { ...rest, limits: pruned };
}
