"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { authorizeAction } from "@/lib/actions/guard";
import { restoreAiConfig, type RestoreResult } from "@/lib/ai/admin/history";
import { restoreDeps } from "@/lib/ai/admin/history-deps";
import { hasPermission } from "@/lib/auth/dal";
import type { Permission } from "@/lib/auth/kit-config";
import { invalidate } from "@/lib/cache/invalidate";
import { forAiAvailability } from "@/lib/cache/plan";
import { log } from "@/lib/log";

// Restores an earlier AI configuration, or the defaults (ticket #145). Super admins (manageAi) and
// developers; the MFA window, the typed text, the version and the paid confirmation are checked in the
// core, which decides from the stored snapshot which parts this user may restore.

const schema = z.object({
  target: z.union([z.object({ kind: z.literal("version"), version: z.number().int().min(1) }), z.object({ kind: z.literal("defaults") })]),
  expectedVersion: z.number().int().min(0),
  typed: z.string().max(100),
  confirmed: z.array(z.string().max(200)).max(100).optional(),
});

export type RestoreState = RestoreResult | { ok: false; error: "invalid" | "not_allowed" | "unexpected" };

const REVALIDATE = ["/admin/ai", "/admin/ai/history", "/admin/ai/chains", "/admin/ai/providers", "/admin/ai/activity", "/admin/ai/blog"];

export async function restoreAiConfigAction(input: unknown): Promise<RestoreState> {
  const auth = await authorizeAction("manageAi");
  if (!auth.ok) return { ok: false, error: "not_allowed" };
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  try {
    const { user } = auth;
    const result = await restoreAiConfig(
      {
        actor: { id: user.id, email: user.email, role: user.role, sid: user.sid },
        ...parsed.data,
        can: (permission) => hasPermission(user, permission as Permission),
      },
      restoreDeps
    );
    if (result.ok && result.changed) {
      await invalidate(forAiAvailability());
      for (const path of REVALIDATE) revalidatePath(path);
    }
    return result;
  } catch (error) {
    log.error("ai restore failed", { error: error instanceof Error ? error.name : "unknown" });
    return { ok: false, error: "unexpected" };
  }
}
