"use server";

import { revalidatePath } from "next/cache";

import { authorizeAction } from "@/lib/actions/guard";
import { done, fail, type ActionState } from "@/lib/actions/state";
import { audit } from "@/lib/admin/audit";
import { MAX_TEST_QUESTIONS, testQuestionSchema } from "@/lib/chatbot/playground";
import { withTx } from "@/lib/data";
import { log } from "@/lib/log";

// The Playground's saved test questions. Visitors never see them, so no public cache is dropped.

const PLAYGROUND_PATH = "/admin/chatbot/playground";
const UNEXPECTED = "Something went wrong. Please try again.";

export async function addTestQuestionAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("manageChatbot");
  if (!auth.ok) return fail(auth.error);

  const parsed = testQuestionSchema.safeParse(String(formData.get("question") ?? ""));
  if (!parsed.success) return fail("Check the question.", { question: parsed.error.issues[0].message });

  try {
    const added = await withTx(async (tx) => {
      if ((await tx.chatTestQuestions.count()) >= MAX_TEST_QUESTIONS) return false;
      const row = await tx.chatTestQuestions.create({ question: parsed.data, createdById: auth.user.id });
      await audit(
        { action: "chatbot.test_question.created", actor: auth.user, entityType: "ChatTestQuestion", entityId: row.id, after: { question: row.question } },
        tx
      );
      return true;
    });
    if (!added) return fail(`There are already ${MAX_TEST_QUESTIONS} test questions. Delete one first.`);
    revalidatePath(PLAYGROUND_PATH);
    return done("Test question saved.");
  } catch (error) {
    log.error("add test question failed", { error: String(error) });
    return fail(UNEXPECTED);
  }
}

export async function deleteTestQuestionAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("manageChatbot");
  if (!auth.ok) return fail(auth.error);

  const id = String(formData.get("id") ?? "");
  try {
    const deleted = await withTx(async (tx) => {
      const row = await tx.chatTestQuestions.find(id);
      if (!row || !(await tx.chatTestQuestions.delete(id))) return false;
      await audit(
        { action: "chatbot.test_question.deleted", actor: auth.user, entityType: "ChatTestQuestion", entityId: id, before: { question: row.question } },
        tx
      );
      return true;
    });
    revalidatePath(PLAYGROUND_PATH);
    return deleted ? done("Test question deleted.") : fail("This test question was already deleted.");
  } catch (error) {
    log.error("delete test question failed", { error: String(error) });
    return fail(UNEXPECTED);
  }
}
