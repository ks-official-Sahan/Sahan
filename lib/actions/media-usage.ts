"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { authorizeAction } from "@/lib/actions/guard";
import { limit } from "@/lib/cache/ratelimit";
import { log } from "@/lib/log";
import { dropMediaAccounts } from "@/lib/media/storage";
import { measureDeps } from "@/lib/media/usage/deps";
import { measureAccount, type MeasureResult } from "@/lib/media/usage/measure";

// "Measure now" for one Media account (ticket #204). The permission comes first;
// the audit row is written with the figures (lib/media/usage/measure.ts). The
// page that calls this needs `maxDuration = 60`: the last request may take 30 s.

const schema = z.object({ id: z.string().trim().min(1).max(32) });
const BUDGET_MS = 20_000;

export type MeasureActionResult = { ok: true; result: MeasureResult } | { ok: false; error: "not_allowed" | "invalid" | "limited" | "unexpected" };

export async function measureMediaAccountAction(input: unknown): Promise<MeasureActionResult> {
  const auth = await authorizeAction("manageMediaAccounts");
  if (!auth.ok) return { ok: false, error: "not_allowed" };
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  if (!(await limit("media:measure:user", auth.user.id)).ok) return { ok: false, error: "limited" };
  try {
    const { id, email, role } = auth.user;
    const result = await measureAccount({ id: parsed.data.id, actor: { id, email, role }, budgetMs: BUDGET_MS }, measureDeps());
    dropMediaAccounts();
    // With the route group: a "layout" path matches the route files, not the URL.
    revalidatePath("/admin/(panel)/media", "layout");
    return { ok: true, result };
  } catch (error) {
    log.error("measuring a media account failed", { error: error instanceof Error ? error.name : "unknown" });
    return { ok: false, error: "unexpected" };
  }
}
