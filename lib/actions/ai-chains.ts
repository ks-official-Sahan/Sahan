"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { authorizeAction } from "@/lib/actions/guard";
import { saveChains, type ChainSaveResult } from "@/lib/ai/admin/chains";
import { chainSaveDeps } from "@/lib/ai/admin/chains-deps";
import { invalidate } from "@/lib/cache/invalidate";
import { forAiAvailability } from "@/lib/cache/plan";
import { log } from "@/lib/log";

// Saves the chains: the Main list and each purpose's choice (tickets #140, #141). Super admins (manageAi),
// checked first; the MFA window (not for a blog-only save), the version and the confirmation are checked in the core.

const schema = z.object({
  scopes: z.array(z.enum(["main", "blog", "chat"])).min(1).max(3),
  chains: z.unknown(),
  expectedVersion: z.number().int().min(0),
  confirmed: z.array(z.string().max(200)).max(100).optional(),
});

export type ChainSaveState = ChainSaveResult | { ok: false; error: "invalid" | "not_allowed" | "unexpected" };

export async function saveChainsAction(input: unknown): Promise<ChainSaveState> {
  const auth = await authorizeAction("manageAi");
  if (!auth.ok) return { ok: false, error: "not_allowed" };
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  try {
    const { user } = auth;
    const result = await saveChains({ actor: { id: user.id, email: user.email, role: user.role, sid: user.sid }, ...parsed.data }, chainSaveDeps);
    if (result.ok && result.changed) {
      await invalidate(forAiAvailability());
      revalidatePath("/admin/ai/chains");
      revalidatePath("/admin/ai");
      revalidatePath("/admin/ai/providers");
    }
    return result;
  } catch (error) {
    log.error("main chain save failed", { error: error instanceof Error ? error.name : "unknown" });
    return { ok: false, error: "unexpected" };
  }
}
