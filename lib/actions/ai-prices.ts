"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { authorizeAction } from "@/lib/actions/guard";
import { invalidate } from "@/lib/cache/invalidate";
import { forAiAvailability } from "@/lib/cache/plan";
import { setModelPrice, type PriceResult } from "@/lib/ai/admin/prices";
import { providerSwitchDeps } from "@/lib/ai/admin/providers-deps";
import { log } from "@/lib/log";

// Changes one model's price (#138). Developers only (manageAiProviders, checked
// first). The MFA window and the version are checked in the core function.

const schema = z.object({
  providerId: z.string().trim().min(1).max(40),
  model: z.string().trim().min(1).max(120),
  price: z.object({ input: z.number(), output: z.number() }).nullable(),
  expectedVersion: z.number().int().min(0),
});

export type ModelPriceState = PriceResult | { ok: false; error: "invalid" | "not_allowed" | "unexpected" };

export async function setModelPriceAction(input: unknown): Promise<ModelPriceState> {
  const auth = await authorizeAction("manageAiProviders");
  if (!auth.ok) return { ok: false, error: "not_allowed" };
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  try {
    const { user } = auth;
    const result = await setModelPrice(
      { actor: { id: user.id, email: user.email, role: user.role, sid: user.sid }, ...parsed.data },
      providerSwitchDeps,
    );
    // The chatbot prices a visitor's run from its kept copy of the configuration.
    if (result.ok && result.changed) await invalidate(forAiAvailability());
    if (result.ok && result.changed) revalidatePath(`/admin/ai/providers/${parsed.data.providerId}`);
    return result;
  } catch (error) {
    log.error("model price change failed", { error: error instanceof Error ? error.name : "unknown" });
    return { ok: false, error: "unexpected" };
  }
}
