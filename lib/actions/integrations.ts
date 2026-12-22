"use server";

import { BUILTIN_ADAPTERS, chainCandidates, checkChain, checkProvider } from "@sahan-sac/ai-core/adapters";
import { paidAllowed } from "@sahan-sac/ai-core/models";
import { paidFor } from "@sahan-sac/ai-core/policy";
import type { ProviderCheck } from "@sahan-sac/ai-core/adapters";
import { limitStop, providerOn, type AiConfig } from "@sahan-sac/ai-core/config";
import { effectiveStrict } from "@sahan-sac/ai-core/strict-limits";

import { authorizeAction } from "@/lib/actions/guard";
import { hasPermission } from "@/lib/auth/dal";
import { describeAiCheck, type AiCheckView } from "@/lib/admin/ai-check";
import { auditSafe } from "@/lib/admin/audit";
import { recordAiRun } from "@/lib/ai/activity/record";
import { liveTestGate } from "@/lib/ai/admin/live-test";
import { guardedFetch } from "@/lib/ai/credentials/address";
import { readCredentialedEnv } from "@/lib/ai/credentials/server";
import { limitUsage, loadAiRuntime, readSavedConfig } from "@/lib/ai/runtime";
import { limit } from "@/lib/cache/ratelimit";

// Manual reachability check for one AI provider or one whole chain, from the
// Integration health panel's Check button. Sends ai-core's one-line
// CHECK_PROMPT, so it spends a few tokens: never run automatically, and
// rate limited in the same bucket as the other AI text tools.

export type AiCheckState = AiCheckView & { ok: boolean; /** The server needs the confirmation before a paid call; ask, then send it again. */ needsConfirmation?: true };

const costsMoney = (names: string[]) => `This check sends a paid request to ${names.join(", ")}, so it costs money. Run it?`;

const CHAINS = { "chain:blog": "blog", "chain:chat": "chat" } as const;

// The live test (ticket #139): saved credentials, the switches and Paid use decide what
// runs, a paid call needs `confirmed` (checked here, not only in the browser), and every
// call that reaches a provider is recorded in Activity.
export async function checkAiProviderAction(id: string, confirmed = false): Promise<AiCheckState> {
  const auth = await authorizeAction("manageAi");
  if (!auth.ok) return { ok: false, reachable: false, message: auth.error };

  const chain = typeof id === "string" && id in CHAINS ? CHAINS[id as keyof typeof CHAINS] : null;
  const adapter = chain ? null : BUILTIN_ADAPTERS.find((candidate) => candidate.id === id);
  if (!chain && !adapter) return { ok: false, reachable: false, message: "Unknown check." };

  if (!(await limit("ai:text:user", auth.user.id)).ok) {
    return { ok: false, reachable: false, message: "Too many AI requests. Wait a while and try again." };
  }

  const credentialed = await readCredentialedEnv();
  const env = credentialed.env;
  const read = await readSavedConfig();
  if (read.kind === "unreadable") return { ok: false, reachable: false, message: "The saved AI setup could not be read, so nothing was run." };
  const config: AiConfig = read.kind === "saved" ? read.saved.config : {};
  const fetchImpl = guardedFetch(credentialed.savedOrigins);

  let result: ProviderCheck;
  if (chain) {
    const runtime = await loadAiRuntime(chain);
    // Only the paid entries that are really in this chain are named (they are already allowed by the runtime).
    const paidNames = runtime.entries.flatMap((entry) => {
      const adapter = BUILTIN_ADAPTERS.find((each) => each.id === entry.group);
      return adapter?.paid(env, chain) ? [adapter.label] : [];
    });
    const gate = liveTestGate({ on: true, paid: paidNames.length > 0, paidAllowed: true, confirmed });
    if (!gate.ok && gate.error === "costs_money") return { ok: false, reachable: false, needsConfirmation: true, message: costsMoney(paidNames) };
    if (runtime.providers.length === 0) return { ok: false, reachable: false, message: "No provider is answering this chain." };
    result = await checkChain(env, chain, { providers: runtime.providers, fetch: fetchImpl, record: recordAiRun, reserve: runtime.reserve });
  } else {
    const adapterPaid = adapter!.paid(env, "chat");
    const usage = await limitUsage(config);
    const model = chainCandidates(env, "chat").find((each) => each.id === adapter!.id)?.model ?? null;
    const stop = usage ? limitStop({ providerId: adapter!.id, model, paid: adapterPaid, config, usage }) : null;
    const gate = liveTestGate({ limited: stop !== null, on: providerOn(config, adapter!.id), paid: adapterPaid, paidAllowed: paidFor(config, adapter!.id, paidAllowed(env)), confirmed });
    if (!gate.ok) {
      if (gate.error === "costs_money") return { ok: false, reachable: false, needsConfirmation: true, message: costsMoney([adapter!.label]) };
      if (gate.error === "limit_reached") return { ok: false, reachable: false, message: stop! };
      const message = gate.error === "off" ? "It is switched off." : "Paid use is not allowed for it.";
      return { ok: false, reachable: false, message };
    }
    // The test is one request through the strict-limit port (ticket #152); a flagged provider with no port is refused.
    const runtime = await loadAiRuntime("chat");
    const strictLimited = effectiveStrict(config.limits?.strict?.[adapter!.id], adapter!.id) !== null;
    result = await checkProvider(env, adapter!.id, { fetch: fetchImpl, record: recordAiRun, reserve: runtime.reserve, strictLimited });
  }
  const view = describeAiCheck(result, chain ? `The ${chain} chain` : adapter!.label);

  await auditSafe({
    action: "integration.ai.checked",
    actor: auth.user,
    entityType: "Integration",
    entityId: result.id,
    meta: { ok: result.ok, reachable: view.reachable, provider: result.provider, errorClass: result.errorClass, ms: result.ms },
  });
  return { ok: true, ...view };
}
