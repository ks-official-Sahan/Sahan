import { Metadata } from "next";
import { redirect } from "next/navigation";

import { requirePermission } from "@/lib/auth/dal";
import { createTrainingEntry } from "@/lib/actions/chatbot";
import type { ActionState } from "@/lib/actions/state";
import PageHeader from "@/components/admin/ui/PageHeader";
import TrainingEntryForm from "@/components/admin/chatbot/TrainingEntryForm";
import { Suspense } from "react";
import FreshState from "@/components/admin/ui/FreshState";
import PanelLoading from "@/app/admin/(panel)/loading";

export const metadata: Metadata = {
  title: "New Training Entry",
  robots: "noindex, nofollow, nocache",
};

async function NewTrainingPageContent() {
  await requirePermission("manageChatbotTraining");

  async function create(previous: ActionState, formData: FormData): Promise<ActionState> {
    "use server";
    const result = await createTrainingEntry(previous, formData);
    if (result.ok) redirect("/admin/chatbot/training");
    return result;
  }

  return (
    <div className="max-w-2xl space-y-8">
      <PageHeader
        title="New Training Entry"
        description="Add a new FAQ or training example for the chatbot."
        back={{ href: "/admin/chatbot/training", label: "Training Data" }}
      />

      <TrainingEntryForm action={create} submitLabel="Create Entry" />
    </div>
  );
}

export default function NewTrainingPage() {
  return (
    <Suspense fallback={<PanelLoading variant="form" />}>
      <FreshState>
        <NewTrainingPageContent />
      </FreshState>
    </Suspense>
  );
}
