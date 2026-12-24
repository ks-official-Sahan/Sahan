import { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";

import DraftAnswerFields from "@/components/admin/chatbot/DraftAnswerFields";
import ActionForm, { ConfirmSubmitButton, SubmitButton } from "@/components/admin/ui/ActionForm";
import FreshState from "@/components/admin/ui/FreshState";
import PageHeader from "@/components/admin/ui/PageHeader";
import { cardClass, linkClass } from "@/components/admin/ui/styles";
import { approveDraftAnswer, dismissDraftAnswer, editDraftAnswer } from "@/lib/actions/draft-answers";
import type { ActionState } from "@/lib/actions/state";
import { formatDateTime } from "@/lib/admin/format";
import { requirePermission } from "@/lib/auth/dal";
import { repos } from "@/lib/data";
import TrainingFormSkeleton from "../../training/new/skeleton";

export const metadata: Metadata = {
  title: "Review draft answer",
  robots: "noindex, nofollow, nocache",
};

const BACK = { href: "/admin/chatbot/improvements", label: "Improvements" };

async function ReviewDraftAnswerContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requirePermission("manageChatbotTraining");

  const draft = await repos.draftAnswers.find(id);
  if (!draft) notFound();

  if (draft.state !== "waiting") {
    return (
      <div className="max-w-2xl space-y-8">
        <PageHeader
          title={draft.state === "approved" ? "Approved draft answer" : "Dismissed draft answer"}
          description={`Decided ${formatDateTime(draft.decidedAt)}.`}
          back={BACK}
        />
        <div className={`${cardClass} space-y-3 text-sm`}>
          <h2 className="text-base font-medium">{draft.question}</h2>
          <p className="whitespace-pre-wrap text-muted-foreground">{draft.answer || "No answer was written."}</p>
          {draft.trainingEntryId ? (
            <Link href={`/admin/chatbot/training/${draft.trainingEntryId}`} className={linkClass}>
              Open the training entry
            </Link>
          ) : null}
        </div>
      </div>
    );
  }

  async function decide(previous: ActionState, formData: FormData): Promise<ActionState> {
    "use server";
    const act = formData.get("intent") === "approve" ? approveDraftAnswer : editDraftAnswer;
    const result = await act(previous, formData);
    if (result.ok) redirect("/admin/chatbot/improvements");
    return result;
  }

  async function dismiss(previous: ActionState, formData: FormData): Promise<ActionState> {
    "use server";
    const result = await dismissDraftAnswer(previous, formData);
    if (result.ok) redirect("/admin/chatbot/improvements");
    return result;
  }

  return (
    <div className="max-w-2xl space-y-8">
      <PageHeader
        title="Review draft answer"
        description="Approving publishes this text to the chatbot. It is checked for secrets, email addresses and phone numbers first."
        back={BACK}
      />

      {/* Keyed by the save time, so a reopened page never shows the text from before a save. */}
      <ActionForm key={draft.updatedAt.toISOString()} action={decide} className="space-y-4">
        <input type="hidden" name="id" value={draft.id} />
        <input type="hidden" name="updatedAt" value={draft.updatedAt.toISOString()} />
        <DraftAnswerFields question={draft.question} answer={draft.answer} />
        <div className="flex flex-wrap gap-3">
          <SubmitButton name="intent" value="approve">
            Approve
          </SubmitButton>
          <SubmitButton name="intent" value="save" variant="secondary">
            Save draft
          </SubmitButton>
        </div>
      </ActionForm>

      <ActionForm action={dismiss} className="border-t border-border pt-6">
        <input type="hidden" name="id" value={draft.id} />
        <ConfirmSubmitButton variant="smallDanger" pendingLabel="Dismissing…" confirmMessage="Dismiss this draft answer? The chatbot will not use it.">
          Dismiss
        </ConfirmSubmitButton>
      </ActionForm>
    </div>
  );
}

export default function ReviewDraftAnswerPage(props: Parameters<typeof ReviewDraftAnswerContent>[0]) {
  return (
    <Suspense fallback={<TrainingFormSkeleton />}>
      <FreshState>
        <ReviewDraftAnswerContent {...props} />
      </FreshState>
    </Suspense>
  );
}
