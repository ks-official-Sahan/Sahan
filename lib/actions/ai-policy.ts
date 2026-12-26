"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { authorizeAction } from "@/lib/actions/guard";
import { setProviderPolicy, type PolicyResult } from "@/lib/ai/admin/policy";
import { providerSwitchDeps } from "@/lib/ai/admin/providers-deps";
import { invalidate } from "@/lib/cache/invalidate";
import { forAiAvailability } from "@/lib/cache/plan";
import { log } from "@/lib/log";

// Paid use and prompt-training permission per provider (ticket #139). Developers only
// (manageAiProviders, checked first). The MFA window and the version are checked in
// the core function.

const schema = z.object({
  providerId: z.string().trim().min(1).max(40),
  field: z.enum(["paidUse", "promptTraining"]),
  value: z.boolean().nullable(),
  expectedVersion: z.number().int().min(0),
});

export type PolicyState = PolicyResult | { ok: false; error: "invalid" | "not_allowed" | "unexpected" };

export async function setProviderPolicyAction(input: unknown): Promise<PolicyState> {
  const auth = await authorizeAction("manageAiProviders");
  if (!auth.ok) return { ok: false, error: "not_allowed" };
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  try {
    const { user } = auth;
    const result = await setProviderPolicy({ actor: { id: user.id, email: user.email, role: user.role, sid: user.sid }, ...parsed.data }, providerSwitchDeps);
    if (result.ok && result.changed) {
      await invalidate(forAiAvailability());
      revalidatePath(`/admin/ai/providers/${parsed.data.providerId}`);
      revalidatePath("/admin/ai/providers");
      revalidatePath("/admin/ai/chains");
      revalidatePath("/admin/ai");
    }
    return result;
  } catch (error) {
    log.error("provider policy change failed", { error: error instanceof Error ? error.name : "unknown" });
    return { ok: false, error: "unexpected" };
  }
}
