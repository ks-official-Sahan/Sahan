"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { authorizeAction } from "@/lib/actions/guard";
import { done, fail, type ActionState } from "@/lib/actions/state";
import { audit } from "@/lib/admin/audit";
import { hasPermission } from "@/lib/auth/dal";
import { invalidate } from "@/lib/cache/invalidate";
import { limit } from "@/lib/cache/ratelimit";
import { TAGS } from "@/lib/cache/tags";
import { proposeDeps } from "@/lib/chatbot/improve/deps";
import { draftFromLead, noTrainingProviders, type LeadDraftResult } from "@/lib/chatbot/improve/lead";
import { proposeFromLead } from "@/lib/chatbot/improve/propose";
import { AI_USES_KEY, aiUsesNow, setAiUse, type ChatbotAiUse } from "@/lib/chatbot/improve/switches";
import { repos, withTx } from "@/lib/data";
import { log } from "@/lib/log";

// The switches of the two AI uses of visitors' words, and the AI proposal from a
// lead (#180). Thin: the rules are in lib/chatbot/improve/*. The switches need
// what the chatbot's own switch needs (lib/actions/ai-switches.ts).

const DENIED = "You do not have permission to do that.";
const UNEXPECTED = "Something went wrong. Please try again.";
const LEAD_DEADLINE_MS = 20_000;

const LEAD_ERRORS: Record<Extract<LeadDraftResult, { ok: false }>["error"], string> = {
  lead_not_found: "That lead no longer exists.",
  not_usable: "Only leads from the contact form can be used.",
  nothing_left: "Too little is left of this lead once personal details are removed. Write the draft by hand.",
  ai_failed: "No usable draft came back. The AI needs a chat provider whose terms say it does not train on what it receives. Try again, or write the draft by hand.",
};

async function saveSwitch(use: ChatbotAiUse, name: string, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("manageChatbotTraining");
  if (!auth.ok) return fail(auth.error);
  if (!hasPermission(auth.user, "manageSettings") && !hasPermission(auth.user, "manageChatbot")) return fail(DENIED);
  const enabled = formData.get("enabled") === "on";
  try {
    const { ok } = await setAiUse({ id: auth.user.id, email: auth.user.email, role: auth.user.role }, use, enabled);
    if (!ok) return fail("This cannot be switched on until a developer records that the new privacy wording is live.");
    await invalidate({ tags: [`settings:${AI_USES_KEY}`, TAGS.settings], paths: [] });
    revalidatePath("/admin/chatbot/settings");
    return done(`${name} switched ${enabled ? "on" : "off"}.`);
  } catch (error) {
    log.error("chatbot AI switch failed", { use, error: error instanceof Error ? error.name : "unknown" });
    return fail(UNEXPECTED);
  }
}

export async function setWeeklyDraftsAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  return saveSwitch("weeklyDrafts", "Weekly drafts", formData);
}

export async function setLeadDraftsAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  return saveSwitch("leadDrafts", "Drafts from leads", formData);
}

/** Proposes a Draft answer from one lead. It waits for approval like any other. */
export async function proposeDraftFromLeadAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("manageChatbotTraining");
  if (!auth.ok) return fail(auth.error);
  if (!hasPermission(auth.user, "viewLeads")) return fail(DENIED);
  const lead = z.string().min(1).max(64).safeParse(formData.get("lead"));
  if (!lead.success) return fail(LEAD_ERRORS.lead_not_found);

  try {
    if (!(await aiUsesNow()).leadDrafts) return fail("AI drafts from leads are switched off.");
    if (!(await limit("ai:text:user", auth.user.id)).ok) return fail("Too many AI requests. Wait a while and try again.");
    const result = await draftFromLead(
      { inquiryId: lead.data, actor: auth.user },
      {
        repos,
        withTx,
        audit,
        propose: async (text) => {
          const deps = await proposeDeps();
          return proposeFromLead(text, { ...deps, providers: noTrainingProviders(deps.providers) }, LEAD_DEADLINE_MS);
        },
      }
    );
    if (!result.ok) return fail(LEAD_ERRORS[result.error]);
    revalidatePath("/admin/chatbot/improvements");
    revalidatePath(`/admin/leads/${lead.data}`);
    return done("Draft answer proposed. Check it on Improvements.");
  } catch (error) {
    // The name only: an error can quote the lead.
    log.error("lead draft proposal failed", { error: error instanceof Error ? error.name : "unknown" });
    return fail(UNEXPECTED);
  }
}
