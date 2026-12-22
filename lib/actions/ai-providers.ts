"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { offUntilAllowed } from "@sahan-sac/ai-core/config";

import { authorizeAction } from "@/lib/actions/guard";
import { setProviderEnabled, type SwitchResult } from "@/lib/ai/admin/providers";
import { providerSwitchDeps } from "@/lib/ai/admin/providers-deps";
import { invalidate } from "@/lib/cache/invalidate";
import { forAiAvailability } from "@/lib/cache/plan";
import { hasPermission } from "@/lib/auth/dal";
import { log } from "@/lib/log";

// Switches one provider on or off. The core (lib/ai/admin/providers.ts) checks the
// MFA window and the version; this action only gates, parses and revalidates.

const schema = z.object({
  providerId: z.string().trim().min(1).max(40),
  enabled: z.boolean(),
  expectedVersion: z.number().int().min(0),
});

export type ProviderSwitchState = SwitchResult | { ok: false; error: "invalid" | "not_allowed" | "unexpected" };

export async function setProviderEnabledAction(input: unknown): Promise<ProviderSwitchState> {
  const auth = await authorizeAction("manageAi");
  if (!auth.ok) return { ok: false, error: "not_allowed" };
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  // Voyage starts blocked: only a developer may allow it (spec 5.4).
  if (offUntilAllowed(parsed.data.providerId) && !hasPermission(auth.user, "manageAiProviders")) return { ok: false, error: "not_allowed" };
  try {
    const { user } = auth;
    const result = await setProviderEnabled(
      { actor: { id: user.id, email: user.email, role: user.role, sid: user.sid }, ...parsed.data },
      providerSwitchDeps
    );
    if (result.ok && result.changed) {
      await invalidate(forAiAvailability());
      revalidatePath("/admin/ai");
      revalidatePath("/admin/ai/providers");
    }
    return result;
  } catch (error) {
    log.error("provider switch failed", { error: error instanceof Error ? error.name : "unknown" });
    return { ok: false, error: "unexpected" };
  }
}
