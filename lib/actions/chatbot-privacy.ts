"use server";

import { revalidatePath } from "next/cache";

import { authorizeAction } from "@/lib/actions/guard";
import { done, fail, type ActionState } from "@/lib/actions/state";
import { SUPER_ROLE } from "@/lib/auth/permissions";
import type { AuthUser } from "@/lib/auth/dal";
import { invalidate } from "@/lib/cache/invalidate";
import { TAGS } from "@/lib/cache/tags";
import { clearWordingLive, PRIVACY_KEY, recordWordingLive, startDeletion, type PrivacyActor, type PrivacyChange } from "@/lib/chatbot/privacy";
import { startDeletionText } from "@/lib/chatbot/privacy-text";
import { log } from "@/lib/log";

// The chatbot's privacy approval (#178). Developers only: the role is checked
// here and again in lib/chatbot/privacy.ts, because no permission grants this.

const SETTINGS_PATH = "/admin/chatbot/settings";

function refusal(result: Extract<PrivacyChange, { ok: false }>): string {
  switch (result.error) {
    case "not_developer":
      return "You do not have permission to do that.";
    case "typed_mismatch":
      return "The text does not match. Type it exactly as shown.";
    case "not_live":
      return "Record that the privacy wording is live first.";
    case "count_changed":
      return `The text does not match the number to delete now. Type "${startDeletionText(result.count ?? 0)}" if that number is right.`;
  }
}

async function run(message: string, work: (actor: PrivacyActor) => Promise<PrivacyChange>): Promise<ActionState> {
  const auth = await authorizeAction("manageChatbot");
  if (!auth.ok) return fail(auth.error);
  const user: AuthUser = auth.user;
  if (user.role !== SUPER_ROLE) return fail("You do not have permission to do that.");
  try {
    const result = await work({ id: user.id, email: user.email, role: user.role });
    if (result.ok && result.changed) await invalidate({ tags: [`settings:${PRIVACY_KEY}`, TAGS.settings], paths: [] });
    revalidatePath(SETTINGS_PATH);
    return result.ok ? done(message) : fail(refusal(result));
  } catch (error) {
    log.error("chatbot privacy change failed", { error: error instanceof Error ? error.name : "unknown" });
    return fail("The change could not be confirmed. Reload the page to see the current state, then try again.");
  }
}

const text = (value: unknown) => (typeof value === "string" ? value.slice(0, 100) : "");

export async function recordWordingLiveAction(typed: string): Promise<ActionState> {
  return run("Recorded. Deletion has not started.", (actor) => recordWordingLive(actor, text(typed)));
}

export async function startDeletionAction(typed: string): Promise<ActionState> {
  return run("Deletion is on. The daily job starts it.", (actor) => startDeletion(actor, text(typed)));
}

export async function clearWordingLiveAction(_previous: ActionState, _formData: FormData): Promise<ActionState> {
  return run("Record cleared. Deletion and both AI uses are off.", (actor) => clearWordingLive(actor));
}
