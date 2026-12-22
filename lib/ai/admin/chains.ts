import { aiConfigSchema, type AiConfig, type ChainEntry } from "@sahan-sac/ai-core/config";
import { candidatesFromChain, checkChainItems, sameChain, startingPaid, type ChainFacts, type ChainItem } from "@sahan-sac/ai-core/chain";
import type { TextPurpose } from "@sahan-sac/ai-core/models";

import type { ProviderSwitchDeps, SaveRow, SwitchActor, StoredConfig } from "./providers";

// Saving the Main chain (ticket #140, spec 4.1, 6). The MFA window is checked first, so a
// refused request reads and writes nothing. Then the version, then the list is validated
// against the facts, then the paid models that would start running must be confirmed
// exactly. The new version and its audit row commit together (deps.save).

export interface ChainSaveInput {
  actor: SwitchActor;
  items: unknown;
  expectedVersion: number;
  /** The paid models the caller saw in the review (`provider/model`). Must equal the server's list. */
  confirmed?: readonly string[];
}

export interface ChainSaveDeps extends Pick<ProviderSwitchDeps, "requireStepUp" | "read" | "save"> {
  /** The providers, models, paid use and training facts (chain.ts), read from the cache and built-in lists only. */
  facts: () => Promise<ChainFacts>;
  /** The resolver's entries for a purpose under a configuration (adapters.ts resolvedProviders). */
  resolve: (config: AiConfig, purpose: TextPurpose) => Promise<ChainEntry[]>;
}

export type ChainSaveError =
  | "step_up_needed"
  | "session_ended"
  | "stale"
  | "unreadable"
  | "confirmation_required"
  | "invalid"
  | "too_long"
  | "unknown_provider"
  | "unknown_model"
  | "effort_not_accepted"
  | "duplicate";

export type ChainSaveResult =
  | { ok: true; changed: boolean; version: number }
  | { ok: false; error: Exclude<ChainSaveError, "confirmation_required">; starting?: undefined }
  | { ok: false; error: "confirmation_required"; starting: string[] };

const PURPOSES: readonly TextPurpose[] = ["blog", "chat"];

/** The configuration with this Main chain in place. Unknown keys and every other setting stay as they were. */
export function withMainChain(config: AiConfig, items: readonly ChainItem[]): AiConfig {
  return { ...config, chains: { ...(config.chains ?? {}), main: [...items] } };
}

/** The paid entries that would start running under `next` for any purpose, and that do not run now. Sorted, once each. */
export async function paidStarting(current: AiConfig, next: AiConfig, deps: Pick<ChainSaveDeps, "resolve">): Promise<string[]> {
  const names = new Set<string>();
  for (const purpose of PURPOSES) {
    const running = await deps.resolve(current, purpose);
    const after = await deps.resolve(next, purpose);
    for (const name of startingPaid(running, after)) names.add(name);
  }
  return [...names].sort();
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

export async function saveMainChain(input: ChainSaveInput, deps: ChainSaveDeps): Promise<ChainSaveResult> {
  const check = await deps.requireStepUp(input.actor);
  if (!check.ok) return { ok: false, error: check.error };

  const stored: StoredConfig | null = await deps.read();
  const currentVersion = stored?.version ?? 0;
  if (currentVersion !== input.expectedVersion) return { ok: false, error: "stale" };
  const parsed = aiConfigSchema.safeParse(stored?.config ?? {});
  if (!parsed.success) return { ok: false, error: "unreadable" };
  const current = parsed.data;

  const facts = await deps.facts();
  const valid = checkChainItems(input.items, facts);
  if (!valid.ok) return { ok: false, error: valid.error };
  const items = valid.items;

  const saved = current.chains?.main ?? null;
  if (sameChain(saved, items)) return { ok: true, changed: false, version: currentVersion };

  const next = withMainChain(current, items);
  const starting = await paidStarting(current, next, deps);
  if (!input.confirmed || !sameList([...input.confirmed].sort(), starting)) return { ok: false, error: "confirmation_required", starting };

  const version = currentVersion + 1;
  const outcome = await deps.save({
    version,
    config: next,
    summary: `Main chain saved: ${items.length} ${items.length === 1 ? "entry" : "entries"}`,
    actor: input.actor,
    event: {
      action: "ai.chains.saved",
      actor: { id: input.actor.id, email: input.actor.email, role: input.actor.role },
      entityType: "AiConfigVersion",
      entityId: String(version),
      meta: { version, paths: ["chains.main"] },
    },
  } satisfies SaveRow);
  if (!outcome.ok) return { ok: false, error: "stale" };
  return { ok: true, changed: true, version };
}
