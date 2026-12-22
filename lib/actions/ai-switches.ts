"use server";

import { revalidatePath } from "next/cache";

import { authorizeAction } from "@/lib/actions/guard";
import { done, fail, type ActionState } from "@/lib/actions/state";
import { setAiSwitch, type AiSwitchName } from "@/lib/ai/admin/switches";
import { providerSwitchDeps } from "@/lib/ai/admin/providers-deps";
import { hasPermission, type AuthUser } from "@/lib/auth/dal";
import { invalidate } from "@/lib/cache/invalidate";
import { forAiAvailability } from "@/lib/cache/plan";
import { log } from "@/lib/log";

// The chatbot and blog AI switches (#146). Each saves a new AI configuration
// version with its audit row in one transaction (lib/ai/admin/switches.ts). The
// chatbot switch replaces two stored flags. Before, anyone who could change one of
// them could switch the chatbot: manageChatbotTraining, plus manageSettings (Feature
// flags) or manageChatbot (chatbot configuration). So the switch needs
// manageChatbotTraining and one of those two; nobody gains or loses it. The blog
// switch needs manageAi.

const UNEXPECTED = "Something went wrong. Please try again.";
const CHANGED_ELSEWHERE = "Someone else changed this. Review their change first.";
const UNREADABLE = "The saved AI setup could not be read, so nothing was changed.";

const REVALIDATE: Record<AiSwitchName, string[]> = {
  chatbot: ["/admin/chatbot", "/admin/chatbot/settings", "/admin/ai"],
  blog: ["/admin/ai", "/admin/ai/blog", "/admin/blog", "/admin/blog/new"],
};

function checkbox(formData: FormData): boolean {
  return formData.get("enabled") === "on" || formData.get("enabled") === "true";
}

async function saveSwitch(which: AiSwitchName, enabled: boolean, user: AuthUser): Promise<ActionState> {
  try {
    const result = await setAiSwitch(
      { actor: { id: user.id, email: user.email, role: user.role, sid: user.sid }, which, enabled },
      { read: providerSwitchDeps.read, save: providerSwitchDeps.save }
    );
    if (!result.ok) return fail(result.error === "taken" ? CHANGED_ELSEWHERE : UNREADABLE);
    if (result.changed) {
      await invalidate(forAiAvailability());
      for (const path of REVALIDATE[which]) revalidatePath(path);
    }
    return done(`${which === "chatbot" ? "Chatbot" : "Blog AI"} switched ${enabled ? "on" : "off"}.`);
  } catch (error) {
    log.error("ai switch failed", { which, error: error instanceof Error ? error.name : "unknown" });
    return fail(UNEXPECTED);
  }
}

export async function setChatbotSwitchAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("manageChatbotTraining");
  if (!auth.ok) return fail(auth.error);
  if (!hasPermission(auth.user, "manageSettings") && !hasPermission(auth.user, "manageChatbot")) {
    return fail("You do not have permission to do that.");
  }
  return saveSwitch("chatbot", checkbox(formData), auth.user);
}

export async function setBlogSwitchAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("manageAi");
  if (!auth.ok) return fail(auth.error);
  return saveSwitch("blog", checkbox(formData), auth.user);
}
