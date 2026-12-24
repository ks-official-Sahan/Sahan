import { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";

import DraftAnswerFields from "@/components/admin/chatbot/DraftAnswerFields";
import ActionForm, { SubmitButton } from "@/components/admin/ui/ActionForm";
import FreshState from "@/components/admin/ui/FreshState";
import PageHeader from "@/components/admin/ui/PageHeader";
import { startDraftAnswer } from "@/lib/actions/draft-answers";
import type { ActionState } from "@/lib/actions/state";
import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { repos } from "@/lib/data";
import TrainingFormSkeleton from "../../training/new/skeleton";

export const metadata: Metadata = {
  title: "New draft answer",
  robots: "noindex, nofollow, nocache",
};

async function NewDraftAnswerContent({ searchParams }: { searchParams: Promise<{ lead?: string | string[] }> }) {
  const user = await requirePermission("manageChatbotTraining");
  const { lead } = await searchParams;
  // Only the id is used: the lead's own text never reaches this form.
  if (lead !== undefined && (typeof lead !== "string" || !hasPermission(user, "viewLeads") || !(await repos.inquiries.findById(lead)))) notFound();

  async function start(previous: ActionState, formData: FormData): Promise<ActionState> {
    "use server";
    const result = await startDraftAnswer(previous, formData);
    if (result.ok) redirect("/admin/chatbot/improvements");
    return result;
  }

  return (
    <div className="max-w-2xl space-y-8">
      <PageHeader
        title="New draft answer"
        description={
          lead
            ? "Write the question in general words. Nothing is copied from the lead: leave out names, contact details and anything private."
            : "It waits on Improvements until someone approves it."
        }
        back={lead ? { href: `/admin/leads/${lead}`, label: "Lead" } : { href: "/admin/chatbot/improvements", label: "Improvements" }}
      />

      <ActionForm action={start} className="space-y-4">
        {lead ? <input type="hidden" name="lead" value={lead} /> : null}
        <DraftAnswerFields />
        <SubmitButton pendingLabel="Saving…">Save draft</SubmitButton>
      </ActionForm>
    </div>
  );
}

export default function NewDraftAnswerPage(props: Parameters<typeof NewDraftAnswerContent>[0]) {
  return (
    <Suspense fallback={<TrainingFormSkeleton />}>
      <FreshState>
        <NewDraftAnswerContent {...props} />
      </FreshState>
    </Suspense>
  );
}
