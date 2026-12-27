"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { authorizeAction } from "@/lib/actions/guard";
import { done, fail, fieldErrorsFrom, formValues, type ActionState } from "@/lib/actions/state";
import { audit } from "@/lib/admin/audit";
import { invalidate } from "@/lib/cache/invalidate";
import { forTraining } from "@/lib/cache/plan";
import { syncKnowledge } from "@/lib/chatbot/knowledge/sync";
import { privateTrainingErrors, trainingFacts, trainingTextChanged } from "@/lib/chatbot/training";
import { repos, withTx } from "@/lib/data";
import { log } from "@/lib/log";
import { correctLateSave } from "@/lib/media/move/late-saves";

// Chatbot training data CRUD. Every mutation goes through authorizeAction()
// (not requirePermission directly) so the mustChangePassword gate applies the
// same way it does for every other admin form action, and mutate + audit run
// in one transaction (withTx), matching lib/actions/works.ts and lib/actions/blog.ts.

const TRAINING_PATH = "/admin/chatbot/training";
const UNEXPECTED = "Something went wrong. Please try again.";

/** The name only: a database error can quote the text it was given. */
const errorName = (error: unknown) => (error instanceof Error ? error.name : "unknown");

const trainingFormSchema = z.object({
  category: z.string().trim().min(1, "Category is required.").max(100),
  question: z.string().trim().min(5, "Use at least 5 characters.").max(2000),
  answer: z.string().trim().min(5, "Use at least 5 characters.").max(5000),
  priority: z.coerce.number().int().min(0).max(100).default(0),
  isActive: z
    .string()
    .optional()
    .transform((value) => value === "on" || value === "true"),
});

/** Create a training entry for the chatbot. */
export async function createTrainingEntry(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("manageChatbotTraining");
  if (!auth.ok) return fail(auth.error);

  const parsed = trainingFormSchema.safeParse(await correctLateSave(formValues(formData)));
  if (!parsed.success) return fail("Check the form.", fieldErrorsFrom(parsed.error.issues));
  const found = privateTrainingErrors(parsed.data);
  if (found) return fail("Not saved. Remove the private detail first.", found);

  try {
    await withTx(async (tx) => {
      const entry = await tx.chatTraining.create({
        category: parsed.data.category,
        question: parsed.data.question,
        answer: parsed.data.answer,
        priority: parsed.data.priority,
        isActive: parsed.data.isActive,
        createdById: auth.user.id,
      });
      await syncKnowledge(tx, "training", [entry.id]);

      await audit(
        {
          action: "chatbot.training.created",
          actor: auth.user,
          entityType: "ChatTrainingEntry",
          entityId: entry.id,
          after: trainingFacts(entry),
        },
        tx
      );
    });

    await invalidate(forTraining());
    revalidatePath(TRAINING_PATH);
    return done("Training entry created.");
  } catch (error) {
    log.error("create training entry failed", { error: errorName(error) });
    return fail(UNEXPECTED);
  }
}

/** Update a training entry. */
export async function updateTrainingEntry(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("manageChatbotTraining");
  if (!auth.ok) return fail(auth.error);

  const id = String(formData.get("id") ?? "");
  if (!id) return fail("Training entry ID is required.");

  const parsed = trainingFormSchema.safeParse(await correctLateSave(formValues(formData)));
  if (!parsed.success) return fail("Check the form.", fieldErrorsFrom(parsed.error.issues));
  const found = privateTrainingErrors(parsed.data);
  if (found) return fail("Not saved. Remove the private detail first.", found);

  try {
    const before = await repos.chatTraining.find(id);
    if (!before) return fail("Training entry not found.");

    await withTx(async (tx) => {
      const entry = await tx.chatTraining.update(id, {
        category: parsed.data.category,
        question: parsed.data.question,
        answer: parsed.data.answer,
        priority: parsed.data.priority,
        isActive: parsed.data.isActive,
      });
      await syncKnowledge(tx, "training", [id]);

      await audit(
        {
          action: "chatbot.training.updated",
          actor: auth.user,
          entityType: "ChatTrainingEntry",
          entityId: id,
          before: trainingFacts(before),
          after: trainingFacts(entry),
          meta: { textChanged: trainingTextChanged(before, entry) },
        },
        tx
      );
    });

    await invalidate(forTraining());
    revalidatePath(TRAINING_PATH);
    // The edit page too: reopening it from the list must show the saved values.
    revalidatePath(`${TRAINING_PATH}/${id}`);
    return done("Training entry updated.");
  } catch (error) {
    log.error("update training entry failed", { error: errorName(error) });
    return fail(UNEXPECTED);
  }
}

/** Delete a training entry. */
export async function deleteTrainingEntry(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("manageChatbotTraining");
  if (!auth.ok) return fail(auth.error);

  const id = String(formData.get("id") ?? "");
  if (!id) return fail("Training entry ID is required.");

  try {
    const before = await repos.chatTraining.find(id);
    if (!before) return fail("Training entry not found.");

    await withTx(async (tx) => {
      await tx.chatTraining.delete(id);
      await syncKnowledge(tx, "training", [id]);

      await audit(
        {
          action: "chatbot.training.deleted",
          actor: auth.user,
          entityType: "ChatTrainingEntry",
          entityId: id,
          before: trainingFacts(before),
        },
        tx
      );
    });

    await invalidate(forTraining());
    revalidatePath(TRAINING_PATH);
    return done("Training entry deleted.");
  } catch (error) {
    log.error("delete training entry failed", { error: errorName(error) });
    return fail(UNEXPECTED);
  }
}

const CONVERSATIONS_PATH = "/admin/chatbot/conversations";

/** Erases one chat session and its messages, e.g. for a data deletion request. */
export async function deleteChatSessionAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("manageChatbot");
  if (!auth.ok) return fail(auth.error);

  const sessionId = String(formData.get("sessionId") ?? "");
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(sessionId)) return fail("Conversation ID is required.");

  try {
    const deleted = await withTx(async (tx) => {
      if (!(await tx.chat.deleteSession(sessionId))) return false;
      // No message bodies or lead details in the audit row: it outlives the deletion.
      await audit({ action: "chatbot.session.deleted", actor: auth.user, entityType: "ChatSession", entityId: sessionId }, tx);
      return true;
    });
    if (!deleted) return fail("Conversation not found.");

    revalidatePath(CONVERSATIONS_PATH);
    return done("Conversation deleted.");
  } catch (error) {
    log.error("delete chat session failed", { sessionId, error: errorName(error) });
    return fail(UNEXPECTED);
  }
}
