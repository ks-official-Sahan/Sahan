import { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { requirePermission } from "@/lib/auth/dal";
import { deleteTrainingEntry, updateTrainingEntry } from "@/lib/actions/chatbot";
import type { ActionState } from "@/lib/actions/state";
import { repos } from "@/lib/data";
import ActionForm, { SubmitButton } from "@/components/admin/ui/ActionForm";
import PageHeader from "@/components/admin/ui/PageHeader";
import TrainingEntryForm from "@/components/admin/chatbot/TrainingEntryForm";
import { Suspense } from "react";
import FreshState from "@/components/admin/ui/FreshState";
import PanelLoading from "@/app/admin/(panel)/loading";

export const metadata: Metadata = {
  title: "Edit Training Entry",
  robots: "noindex, nofollow, nocache",
};

async function EditTrainingPageContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requirePermission("manageChatbotTraining");

  const entry = await repos.chatTraining.find(id);
  if (!entry) notFound();

  async function update(previous: ActionState, formData: FormData): Promise<ActionState> {
    "use server";
    const result = await updateTrainingEntry(previous, formData);
    if (result.ok) redirect("/admin/chatbot/training");
    return result;
  }

  async function remove(previous: ActionState, formData: FormData): Promise<ActionState> {
    "use server";
    const result = await deleteTrainingEntry(previous, formData);
    if (result.ok) redirect("/admin/chatbot/training");
    return result;
  }

  return (
    <div className="max-w-2xl space-y-8">
      <PageHeader
        title="Edit Training Entry"
        description="Update this FAQ or training example for the chatbot."
        back={{ href: "/admin/chatbot/training", label: "Training Data" }}
      />

      {/* Keyed by the save time: Next keeps a visited page mounted, so reopening it after
          a save would otherwise show the field values from before the save. */}
      <TrainingEntryForm
        key={entry.updatedAt.toISOString()}
        action={update}
        submitLabel="Save Changes"
        initial={{
          id: entry.id,
          category: entry.category,
          question: entry.question,
          answer: entry.answer,
          priority: entry.priority,
          isActive: entry.isActive,
        }}
      />

      <ActionForm action={remove} className="border-t border-border pt-6">
        <input type="hidden" name="id" value={entry.id} />
        <SubmitButton variant="smallDanger" pendingLabel="Deleting…">
          Delete Entry
        </SubmitButton>
      </ActionForm>
    </div>
  );
}

export default function EditTrainingPage(props: Parameters<typeof EditTrainingPageContent>[0]) {
  return (
    <Suspense fallback={<PanelLoading variant="form" />}>
      <FreshState>
        <EditTrainingPageContent {...props} />
      </FreshState>
    </Suspense>
  );
}
