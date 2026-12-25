"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { authorizeAction } from "@/lib/actions/guard";
import { hasPermission, type AuthUser } from "@/lib/auth/dal";
import { invalidate } from "@/lib/cache/invalidate";
import { forAiAvailability } from "@/lib/cache/plan";
import { credentialDeps, providerLabel, reencryptDeps } from "@/lib/ai/credentials/deps";
import { removeCredential, revealCredential, saveCredential, type CredentialActor, type CredentialError } from "@/lib/ai/credentials/core";
import { reencryptCredentials } from "@/lib/ai/admin/reencrypt";
import { log } from "@/lib/log";

// Saved provider credentials (#136). Each action checks its permission first, then
// the core checks the MFA window, then does the work (lib/ai/credentials/core.ts).
// No result ever carries a value, except a reveal's single field after its audit row.

const providerId = z.string().trim().min(1).max(40);

const saveSchema = z.object({
  providerId,
  values: z.record(z.string().max(40), z.string().max(4000)),
  acceptFailedCheck: z.boolean().optional().default(false),
});
const revealSchema = z.object({ providerId, field: z.string().trim().min(1).max(60) });
const removeSchema = z.object({ providerId, typedName: z.string().max(120) });

type Refused = { ok: false; error: CredentialError | "invalid" | "unexpected" };

function actorOf(user: AuthUser, canReveal: boolean): CredentialActor {
  return { id: user.id, email: user.email, role: user.role, sid: user.sid, canReveal };
}

export async function saveAiCredentialAction(input: unknown) {
  const auth = await authorizeAction("manageAi");
  if (!auth.ok) return { ok: false, error: "not_allowed" } as Refused;
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" } as Refused;
  try {
    const result = await saveCredential(
      { actor: actorOf(auth.user, hasPermission(auth.user, "manageAiProviders")), ...parsed.data },
      credentialDeps(),
    );
    if (result.ok) await revalidateAfter();
    return result;
  } catch (error) {
    log.error("saving a provider credential failed", { error: error instanceof Error ? error.name : "unknown" });
    return { ok: false, error: "unexpected" } as Refused;
  }
}

async function revalidateAfter() {
  await invalidate(forAiAvailability());
  revalidatePath("/admin/ai");
  revalidatePath("/admin/ai/providers");
}

export async function revealAiCredentialAction(input: unknown) {
  const auth = await authorizeAction("manageAiProviders");
  if (!auth.ok) return { ok: false, error: "not_allowed" } as Refused;
  const parsed = revealSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" } as Refused;
  try {
    return await revealCredential({ actor: actorOf(auth.user, true), ...parsed.data }, credentialDeps());
  } catch (error) {
    log.error("revealing a provider credential failed", { error: error instanceof Error ? error.name : "unknown" });
    return { ok: false, error: "unexpected" } as Refused;
  }
}

export async function removeAiCredentialAction(input: unknown) {
  const auth = await authorizeAction("manageAi");
  if (!auth.ok) return { ok: false, error: "not_allowed" } as Refused;
  const parsed = removeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" } as Refused;
  try {
    const result = await removeCredential({ actor: actorOf(auth.user, hasPermission(auth.user, "manageAiProviders")), ...parsed.data }, credentialDeps());
    if (result.ok) await revalidateAfter();
    return result;
  } catch (error) {
    log.error("removing a provider credential failed", { error: error instanceof Error ? error.name : "unknown" });
    return { ok: false, error: "unexpected" } as Refused;
  }
}

// Re-encrypt (#137): developers only. Authorizes first; the MFA window is checked inside the core.
export async function reencryptAiCredentialsAction() {
  const auth = await authorizeAction("manageAiProviders");
  if (!auth.ok) return { ok: false, error: "not_allowed" } as Refused;
  try {
    const result = await reencryptCredentials({ actor: actorOf(auth.user, true) }, reencryptDeps());
    if (!result.ok) return result;
    // Same values either way, but the chatbot's kept copy holds rows sealed with the old key, so it is dropped.
    if (result.resealed.length > 0) {
      await invalidate(forAiAvailability());
      revalidatePath("/admin/ai");
      revalidatePath("/admin/ai/providers");
    }
    // Provider names for the page, never ids: the client has no access to the labels.
    const named = (ids: string[]) => ids.map((id) => providerLabel(id) ?? id);
    return { ok: true as const, resealed: named(result.resealed), current: result.current.length, unreadable: named(result.unreadable), changed: named(result.changed) };
  } catch (error) {
    log.error("re-encrypting saved provider credentials failed", { error: error instanceof Error ? error.name : "unknown" });
    return { ok: false, error: "unexpected" } as Refused;
  }
}
