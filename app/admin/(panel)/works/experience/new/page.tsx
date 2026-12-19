import type { Metadata } from "next";
import { redirect } from "next/navigation";

import ExperienceForm from "@/components/admin/works/ExperienceForm";
import PageHeader from "@/components/admin/ui/PageHeader";
import { createExperienceAction } from "@/lib/actions/works";
import type { ActionState } from "@/lib/actions/state";
import { requirePermission } from "@/lib/auth/dal";
import { Suspense } from "react";
import FreshState from "@/components/admin/ui/FreshState";
import PanelLoading from "@/app/admin/(panel)/loading";

export const metadata: Metadata = { title: "New Experience Entry", robots: "noindex, nofollow, nocache" };

async function NewExperiencePageContent() {
  await requirePermission("editCollections");

  async function create(previous: ActionState, formData: FormData): Promise<ActionState> {
    "use server";
    const result = await createExperienceAction(previous, formData);
    if (result.ok) redirect("/admin/works/experience");
    return result;
  }

  return (
    <div className="w-full max-w-6xl space-y-6">
      <PageHeader
        back={{ href: "/admin/works/experience", label: "Experience" }}
        title="New experience entry"
        description="Add a work history entry. It is saved unpublished."
      />

      <ExperienceForm action={create} />
    </div>
  );
}

export default function NewExperiencePage() {
  return (
    <Suspense fallback={<PanelLoading variant="formAside" />}>
      <FreshState>
        <NewExperiencePageContent />
      </FreshState>
    </Suspense>
  );
}
