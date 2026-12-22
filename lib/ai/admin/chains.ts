import { aiConfigSchema, type AiConfig, type ChainEntry } from "@sahan-sac/ai-core/config";
import { checkChainItems, mainChainSchema, purposeChainSchema, sameChain, startingPaid, type ChainCheck, type ChainCheckError, type ChainFacts, type ChainItem, type ChainPurposes } from "@sahan-sac/ai-core/chain";
import type { TextPurpose } from "@sahan-sac/ai-core/models";
import { z } from "zod";

import type { ProviderSwitchDeps, SaveRow, SwitchActor, StoredConfig } from "./providers";
import { changedScopes, PURPOSES, SCOPE_PATH, withChains, type ChainScope, type ChainsConfig } from "./chain-preview";

// Saving the chains (tickets #140, #141, spec 4.1, 6). The MFA window is checked first whenever the
// Main or a chat part is in scope, so a refused request reads and writes nothing. A blog-only save
// needs no window, only the confirmation. The changed parts must all be in scope. The new version
// and its audit row commit together (deps.save).

export interface ChainSaveInput {
  actor: SwitchActor;
  /** The parts the editor changed. Any saved part that differs and is not listed here refuses the save. */
  scopes: readonly ChainScope[];
  /** The whole chain part of the draft: the Main list and each purpose's choice (chains.ts validates it). */
  chains: unknown;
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

const draftSchema = z.object({ main: z.unknown().optional(), purposes: z.record(z.string(), z.unknown()).optional() });

/** A list equal to the saved one passes as it is: a model retired since then is skipped at run time and must not block other saves. */
function checkList(raw: unknown, stored: ChainItem[] | undefined, facts: ChainFacts): ChainCheck {
  const shape = mainChainSchema.safeParse(raw);
  if (stored && shape.success && sameChain(shape.data, stored)) return { ok: true, items: stored };
  return checkChainItems(raw, facts);
}

/** Checks every changed list of the draft against the facts (the same rules for the Main list and the custom ones). */
export function validateChains(input: unknown, facts: ChainFacts, saved?: ChainsConfig): { ok: true; chains: ChainsConfig } | { ok: false; error: ChainCheckError | "invalid" } {
  const parsed = draftSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  const chains: ChainsConfig = {};
  if (parsed.data.main !== undefined) {
    const main = checkList(parsed.data.main, saved?.main, facts);
    if (!main.ok) return { ok: false, error: main.error };
    chains.main = main.items;
  }
  if (parsed.data.purposes) {
    const purposes: ChainPurposes = {};
    for (const purpose of PURPOSES) {
      const raw = parsed.data.purposes[purpose];
      if (raw === undefined) continue;
      const choice = purposeChainSchema.safeParse(raw);
      if (!choice.success) return { ok: false, error: "invalid" };
      if (choice.data.follow === "custom" && !choice.data.custom) return { ok: false, error: "invalid" };
      if (choice.data.custom) {
        const custom = checkList(choice.data.custom, saved?.purposes?.[purpose]?.custom, facts);
        if (!custom.ok) return { ok: false, error: custom.error };
        purposes[purpose] = { follow: choice.data.follow, custom: custom.items };
      } else {
        purposes[purpose] = { follow: choice.data.follow };
      }
    }
    chains.purposes = purposes;
  }
  return { ok: true, chains };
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

export async function saveChains(input: ChainSaveInput, deps: ChainSaveDeps): Promise<ChainSaveResult> {
  if (input.scopes.some((scope) => scope !== "blog")) {
    const check = await deps.requireStepUp(input.actor);
    if (!check.ok) return { ok: false, error: check.error };
  }

  const stored: StoredConfig | null = await deps.read();
  const currentVersion = stored?.version ?? 0;
  if (currentVersion !== input.expectedVersion) return { ok: false, error: "stale" };
  const parsed = aiConfigSchema.safeParse(stored?.config ?? {});
  if (!parsed.success) return { ok: false, error: "unreadable" };
  const current = parsed.data;

  const facts = await deps.facts();
  const valid = validateChains(input.chains, facts, current.chains);
  if (!valid.ok) return { ok: false, error: valid.error };
  const next = withChains(current, valid.chains);

  const changed = changedScopes(current.chains, next.chains ?? {});
  if (changed.length === 0) return { ok: true, changed: false, version: currentVersion };
  if (changed.some((scope) => !input.scopes.includes(scope))) return { ok: false, error: "invalid" };

  const starting = await paidStarting(current, next, deps);
  if (!input.confirmed || !sameList([...input.confirmed].sort(), starting)) return { ok: false, error: "confirmation_required", starting };

  const paths = changed.map((scope) => SCOPE_PATH[scope]);
  const version = currentVersion + 1;
  const outcome = await deps.save({
    version,
    config: next,
    summary: `Chains saved: ${paths.join(", ")}`,
    actor: input.actor,
    event: {
      action: "ai.chains.saved",
      actor: { id: input.actor.id, email: input.actor.email, role: input.actor.role },
      entityType: "AiConfigVersion",
      entityId: String(version),
      meta: { version, paths },
    },
  } satisfies SaveRow);
  if (!outcome.ok) return { ok: false, error: "stale" };
  return { ok: true, changed: true, version };
}
