"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { authorizeAction } from "@/lib/actions/guard";
import { UPLOAD_CHAIN_TYPES } from "@/lib/data/media-upload-chains";
import { log } from "@/lib/log";
import { MAX_CHAIN_ACCOUNTS, saveUploadChain, type ChainSaveResult } from "@/lib/media/chains";
import { chainDeps } from "@/lib/media/chains-deps";

// Saves one Upload chain, or returns a type to the Main upload chain (#201).
// The permission is checked first; the step-up window, the list and the check
// that nobody changed it meanwhile are in the core (lib/media/chains.ts).

// One id over the limit is let through, so the core can say the list is too long.
const ids = z.array(z.string().min(1).max(100)).max(MAX_CHAIN_ACCOUNTS + 1);
const schema = z.object({ type: z.enum(UPLOAD_CHAIN_TYPES), accountIds: ids.nullable(), expected: ids.nullable() });

export type UploadChainSaveState = ChainSaveResult | { ok: false; error: "not_allowed" | "unexpected" };

export async function saveUploadChainAction(input: unknown): Promise<UploadChainSaveState> {
  const auth = await authorizeAction("manageMediaAccounts");
  if (!auth.ok) return { ok: false, error: "not_allowed" };
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  try {
    const { user } = auth;
    const result = await saveUploadChain({ actor: { id: user.id, email: user.email, role: user.role, sid: user.sid }, ...parsed.data }, chainDeps);
    if (result.ok) revalidatePath("/admin/media/chain");
    return result;
  } catch (error) {
    log.error("upload chain save failed", { error: error instanceof Error ? error.name : "unknown" });
    return { ok: false, error: "unexpected" };
  }
}
