"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { paidAllowed } from "@sahan-sac/ai-core/models";
import { authorizeAction } from "@/lib/actions/guard";
import { LIMIT_PERMISSIONS, setModelLimits, setProviderLimits, type LimitResult } from "@/lib/ai/admin/limits";
import { providerSwitchDeps } from "@/lib/ai/admin/providers-deps";
import { getEnv } from "@/lib/env";
import { invalidate } from "@/lib/cache/invalidate";
import { forAiAvailability } from "@/lib/cache/plan";
import { log } from "@/lib/log";

// Usage limits (ticket #142). A provider's limit needs a developer (manageAiProviders)
// and the MFA window; a model's limit needs super admin or developer (manageAi) and a
// confirmation in the page. Each permission is checked before the input is read.
// The core functions check the version, the bounds and the price rules.

const providerSchema = z.object({ providerId: z.string().trim().min(1).max(40), limits: z.unknown(), expectedVersion: z.number().int().min(0) });
const modelSchema = providerSchema.extend({ model: z.string().trim().min(1).max(120) });

export type LimitState = LimitResult | { ok: false; error: "invalid" | "not_allowed" | "unexpected" };

export async function setProviderLimitsAction(input: unknown): Promise<LimitState> {
  const auth = await authorizeAction(LIMIT_PERMISSIONS.provider);
  if (!auth.ok) return { ok: false, error: "not_allowed" };
  const parsed = providerSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  try {
    const { user } = auth;
    const result = await setProviderLimits({ actor: { id: user.id, email: user.email, role: user.role, sid: user.sid }, envPaid: paidAllowed(getEnv()), ...parsed.data }, { ...providerSwitchDeps });
    if (result.ok && result.changed) await afterChange(parsed.data.providerId);
    return result;
  } catch (error) {
    log.error("provider limits change failed", { error: error instanceof Error ? error.name : "unknown" });
    return { ok: false, error: "unexpected" };
  }
}

export async function setModelLimitsAction(input: unknown): Promise<LimitState> {
  const auth = await authorizeAction(LIMIT_PERMISSIONS.model);
  if (!auth.ok) return { ok: false, error: "not_allowed" };
  const parsed = modelSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  try {
    const { user } = auth;
    const result = await setModelLimits({ actor: { id: user.id, email: user.email, role: user.role, sid: user.sid }, envPaid: paidAllowed(getEnv()), ...parsed.data }, providerSwitchDeps);
    if (result.ok && result.changed) await afterChange(parsed.data.providerId);
    return result;
  } catch (error) {
    log.error("model limits change failed", { error: error instanceof Error ? error.name : "unknown" });
    return { ok: false, error: "unexpected" };
  }
}

async function afterChange(providerId: string): Promise<void> {
  // A limit can stop chat from answering, so availability is refreshed (spec 4).
  await invalidate(forAiAvailability());
  revalidatePath(`/admin/ai/providers/${providerId}`);
  revalidatePath("/admin/ai");
}
