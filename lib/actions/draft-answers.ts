"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { authorizeAction } from "@/lib/actions/guard";
import { done, fail, fieldErrorsFrom, formValues, type ActionState } from "@/lib/actions/state";
import { audit } from "@/lib/admin/audit";
import { hasPermission } from "@/lib/auth/dal";
import { invalidate } from "@/lib/cache/invalidate";
import { forTraining } from "@/lib/cache/plan";
import { approveDraft, dismissDraft, editDraft, startDraft, type ApproveDeps, type DraftError } from "@/lib/chatbot/draft-answers";
import { loadExternal, syncKnowledge } from "@/lib/chatbot/knowledge/sync";
import { withTx } from "@/lib/data";
import { log } from "@/lib/log";

// Draft answers (#177). Thin: the rules are in lib/chatbot/draft-answers.ts.

const PERMISSION = "manageChatbotTraining";
const IMPROVEMENTS_PATH = "/admin/chatbot/improvements";
const UNEXPECTED = "Something went wrong. Please try again.";
const ERRORS: Record<DraftError, string> = {
  lead_not_found: "That lead no longer exists.",
  changed: "This draft was changed or decided since you opened it. Open it again from Improvements.",
};

const deps: ApproveDeps = { withTx, audit, loadExternal, syncKnowledge };

const id = z.string().min(1).max(64);
const question = z.string().trim().min(5, "Use at least 5 characters.").max(2000);
// A draft may wait without an answer; approving needs one. Limits match the Training entry form.
const draftSchema = z.object({ question, answer: z.string().trim().max(5000) });
const savedSchema = z.object({ id, updatedAt: z.iso.datetime().transform((value) => new Date(value)) });
const editSchema = draftSchema.extend(savedSchema.shape);
const approveSchema = editSchema.extend({ answer: z.string().trim().min(5, "Write an answer of at least 5 characters first.").max(5000) });

function failed(what: string, error: unknown): ActionState {
  // The name only: a database error can quote the text it was given.
  log.error(`${what} draft answer failed`, { error: error instanceof Error ? error.name : "unknown" });
  return fail(UNEXPECTED);
}

function refresh(draftId: string | null, inquiryId: string | null) {
  revalidatePath(IMPROVEMENTS_PATH);
  if (draftId) revalidatePath(`${IMPROVEMENTS_PATH}/${draftId}`);
  if (inquiryId) revalidatePath(`/admin/leads/${inquiryId}`);
}

/** Saves a new draft. With a `lead` field it marks that lead as used, which also needs access to leads. */
export async function startDraftAnswer(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction(PERMISSION);
  if (!auth.ok) return fail(auth.error);
  const parsed = draftSchema.extend({ lead: id.optional() }).safeParse(formValues(formData));
  if (!parsed.success) return fail("Check the form.", fieldErrorsFrom(parsed.error.issues));
  const { lead, ...text } = parsed.data;
  if (lead && !hasPermission(auth.user, "viewLeads")) return fail("You do not have permission to do that.");

  try {
    const result = await startDraft({ ...text, inquiryId: lead ?? null, actor: auth.user }, deps);
    if (!result.ok) return fail(ERRORS[result.error]);
    refresh(null, result.inquiryId);
    return done("Draft answer saved.");
  } catch (error) {
    return failed("start", error);
  }
}

export async function editDraftAnswer(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction(PERMISSION);
  if (!auth.ok) return fail(auth.error);
  const parsed = editSchema.safeParse(formValues(formData));
  if (!parsed.success) return fail("Check the form.", fieldErrorsFrom(parsed.error.issues));

  try {
    const result = await editDraft({ ...parsed.data, actor: auth.user }, deps);
    if (!result.ok) return fail(ERRORS[result.error]);
    refresh(parsed.data.id, null);
    return done("Draft answer saved.");
  } catch (error) {
    return failed("edit", error);
  }
}

/** Approves the text in the form, edits included. */
export async function approveDraftAnswer(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction(PERMISSION);
  if (!auth.ok) return fail(auth.error);
  const parsed = approveSchema.safeParse(formValues(formData));
  if (!parsed.success) return fail("Check the form.", fieldErrorsFrom(parsed.error.issues));

  try {
    const result = await approveDraft({ ...parsed.data, actor: auth.user }, deps);
    if (!result.ok) {
      if (result.error !== "private_detail") return fail(ERRORS[result.error]);
      return fail("Not approved. Remove the private detail first.", {
        [result.field]: `This looks like it holds ${result.found}. Remove it, then approve again.`,
      });
    }
    await invalidate(forTraining());
    refresh(parsed.data.id, result.inquiryId);
    revalidatePath("/admin/chatbot/training");
    return done("Approved. The chatbot can now use this answer.");
  } catch (error) {
    return failed("approve", error);
  }
}

export async function dismissDraftAnswer(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction(PERMISSION);
  if (!auth.ok) return fail(auth.error);
  const parsed = id.safeParse(formData.get("id"));
  if (!parsed.success) return fail("Draft answer ID is required.");

  try {
    const result = await dismissDraft({ id: parsed.data, actor: auth.user }, deps);
    if (!result.ok) return fail(ERRORS[result.error]);
    refresh(parsed.data, result.inquiryId);
    return done("Draft answer dismissed.");
  } catch (error) {
    return failed("dismiss", error);
  }
}
