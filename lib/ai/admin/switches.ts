import { aiConfigSchema } from "@sahan-sac/ai-core/config";

import type { SaveRow, StoredConfig, SwitchActor } from "./providers";

// Switching the chatbot or the blog AI on or off (#146). Both are saved as a new
// version of the AI configuration, like a provider switch, but need no MFA window
// (design section 6). The core takes its dependencies last, so tests use fakes.

export type AiSwitchName = "chatbot" | "blog";

export interface AiSwitchInput {
  actor: SwitchActor;
  which: AiSwitchName;
  enabled: boolean;
}

export interface AiSwitchDeps {
  /** The newest saved version, or null before the first save. */
  read: () => Promise<StoredConfig | null>;
  /** Inserts the version and its audit row in one transaction. `taken` when another save took the version first. */
  save: (row: SaveRow) => Promise<{ ok: true } | { ok: false; error: "taken" }>;
}

export type AiSwitchResult = { ok: true; changed: boolean; version: number } | { ok: false; error: "unreadable" | "taken" };

const LABEL: Record<AiSwitchName, string> = { chatbot: "chatbot", blog: "blog AI" };

export async function setAiSwitch(input: AiSwitchInput, deps: AiSwitchDeps): Promise<AiSwitchResult> {
  const stored = await deps.read();
  const currentVersion = stored?.version ?? 0;
  const parsed = aiConfigSchema.safeParse(stored?.config ?? {});
  if (!parsed.success) return { ok: false, error: "unreadable" };

  const config = parsed.data;
  if (config.switches?.[input.which] === input.enabled) return { ok: true, changed: false, version: currentVersion };

  const version = currentVersion + 1;
  const path = `switches.${input.which}`;
  const outcome = await deps.save({
    version,
    config: { ...config, switches: { ...config.switches, [input.which]: input.enabled } },
    summary: `${LABEL[input.which]} ${input.enabled ? "switched on" : "switched off"}`,
    actor: input.actor,
    event: {
      action: "ai.switch.changed",
      actor: { id: input.actor.id, email: input.actor.email, role: input.actor.role },
      entityType: "AiConfigVersion",
      entityId: String(version),
      meta: { version, paths: [path] },
    },
  });
  if (!outcome.ok) return { ok: false, error: "taken" };
  return { ok: true, changed: true, version };
}
