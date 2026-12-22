import "server-only";

import { BUILTIN_ADAPTERS } from "@sahan-sac/ai-core/adapters";
import { aiConfigSchema, modelPriceSchema, type AiConfig } from "@sahan-sac/ai-core/config";
import type { ModelPrice } from "@sahan-sac/ai-core/catalog";

import type { ProviderSwitchDeps, SaveRow, SwitchActor } from "./providers";

// A developer's price for one model (#138, spec 4.5). The MFA window is checked
// first, so a refused request reads and writes nothing. `price: null` removes the
// change and the built-in price applies again. The saved version and its audit row
// commit together (providers.ts pattern). Rows already logged are never touched.

export interface PriceInput {
  actor: SwitchActor;
  providerId: string;
  model: string;
  price: ModelPrice | null;
  expectedVersion: number;
}

export type PriceResult =
  | { ok: true; changed: boolean; version: number }
  | { ok: false; error: "step_up_needed" | "session_ended" | "unknown_provider" | "invalid_price" | "stale" | "unreadable" };

const MODEL_ID = /^[A-Za-z0-9._:/-]{1,120}$/;

export async function setModelPrice(input: PriceInput, deps: ProviderSwitchDeps): Promise<PriceResult> {
  const check = await deps.requireStepUp(input.actor);
  if (!check.ok) return { ok: false, error: check.error };
  if (!BUILTIN_ADAPTERS.some((adapter) => adapter.id === input.providerId)) return { ok: false, error: "unknown_provider" };
  if (!MODEL_ID.test(input.model)) return { ok: false, error: "invalid_price" };
  const price = input.price === null ? null : modelPriceSchema.safeParse(input.price);
  if (price !== null && !price.success) return { ok: false, error: "invalid_price" };

  const stored = await deps.read();
  const currentVersion = stored?.version ?? 0;
  if (currentVersion !== input.expectedVersion) return { ok: false, error: "stale" };
  const parsed = aiConfigSchema.safeParse(stored?.config ?? {});
  if (!parsed.success) return { ok: false, error: "unreadable" };

  const next = withPrice(parsed.data, input.providerId, input.model, price === null ? null : price.data);
  const version = currentVersion + 1;
  const path = `prices.${input.providerId}.${input.model}`;
  const outcome = await deps.save({
    version,
    config: next,
    summary: price === null ? `${input.providerId} ${input.model} price back to built-in` : `${input.providerId} ${input.model} price changed`,
    actor: input.actor,
    event: {
      action: "ai.price.changed",
      actor: { id: input.actor.id, email: input.actor.email, role: input.actor.role },
      entityType: "AiConfigVersion",
      entityId: String(version),
      meta: { version, paths: [path] },
    },
  } satisfies SaveRow);
  if (!outcome.ok) return { ok: false, error: "stale" };
  return { ok: true, changed: true, version };
}

/** Sparse: removing a change drops its key; other providers, models and unknown keys stay as they were. */
function withPrice(config: AiConfig, providerId: string, model: string, price: ModelPrice | null): AiConfig {
  const prices = { ...(config.prices ?? {}) };
  const forProvider = { ...(prices[providerId] ?? {}) };
  if (price === null) delete forProvider[model];
  else forProvider[model] = price;
  if (Object.keys(forProvider).length === 0) delete prices[providerId];
  else prices[providerId] = forProvider;
  if (Object.keys(prices).length === 0) {
    const { prices: _empty, ...rest } = config;
    return rest;
  }
  return { ...config, prices };
}
