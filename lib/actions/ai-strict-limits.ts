"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { authorizeAction } from "@/lib/actions/guard";
import { setStrictLimits, type StrictLimitsResult } from "@/lib/ai/admin/strict-limits";
import { providerSwitchDeps } from "@/lib/ai/admin/providers-deps";
import { invalidate } from "@/lib/cache/invalidate";
import { forAiAvailability } from "@/lib/cache/plan";
import { log } from "@/lib/log";

// Strict limits (ticket #152). Developers only (manageAiProviders), checked before the input is read.
// The core checks the MFA window, the version, Voyage's total and the bounds.

const schema = z.object({ providerId: z.string().trim().min(1).max(40), limits: z.unknown(), expectedVersion: z.number().int().min(0) });

export type StrictLimitsState = StrictLimitsResult | { ok: false; error: "invalid" | "not_allowed" | "unexpected" };

export async function setStrictLimitsAction(input: unknown): Promise<StrictLimitsState> {
  const auth = await authorizeAction("manageAiProviders");
  if (!auth.ok) return { ok: false, error: "not_allowed" };
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  try {
    const { user } = auth;
    const result = await setStrictLimits({ actor: { id: user.id, email: user.email, role: user.role, sid: user.sid }, ...parsed.data }, providerSwitchDeps);
    if (result.ok && result.changed) {
      // A strict limit can stop chat from answering, so availability is refreshed (spec 4).
      await invalidate(forAiAvailability());
      revalidatePath(`/admin/ai/providers/${parsed.data.providerId}`);
      revalidatePath("/admin/ai");
    }
    return result;
  } catch (error) {
    log.error("strict limits change failed", { error: error instanceof Error ? error.name : "unknown" });
    return { ok: false, error: "unexpected" };
  }
}
