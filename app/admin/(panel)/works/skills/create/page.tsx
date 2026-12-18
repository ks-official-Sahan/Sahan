import type { Metadata } from "next";
import { redirect } from "next/navigation";

import ActionForm, { Field, SubmitButton } from "@/components/admin/ui/ActionForm";
import PageHeader from "@/components/admin/ui/PageHeader";
import { cardClass } from "@/components/admin/ui/styles";
import { createSkillGroupAction } from "@/lib/actions/works";
import type { ActionState } from "@/lib/actions/state";
import { requirePermission } from "@/lib/auth/dal";
import { Suspense } from "react";
import FreshState from "@/components/admin/ui/FreshState";
import PanelLoading from "@/app/admin/(panel)/loading";

export const metadata: Metadata = { title: "New Skill Group", robots: "noindex, nofollow, nocache" };

async function NewSkillGroupPageContent() {
  await requirePermission("editCollections");

  async function create(previous: ActionState, formData: FormData): Promise<ActionState> {
    "use server";
    const result = await createSkillGroupAction(previous, formData);
    if (result.ok) redirect("/admin/works/skills");
    return result;
  }

  return (
    <div className="w-full max-w-2xl space-y-6">
      <PageHeader
        back={{ href: "/admin/works/skills", label: "Skills" }}
        title="New skill group"
        description="Add skills to it after creating the group."
      />

      <ActionForm action={create} className={`${cardClass} space-y-4`}>
        <Field label="Key" name="key" required placeholder="e.g. SC1" hint="Stable identifier, cannot be changed later." />
        <Field label="Label" name="label" required placeholder="e.g. Languages" />
        <SubmitButton pendingLabel="Creating…">Create group</SubmitButton>
      </ActionForm>
    </div>
  );
}

export default function NewSkillGroupPage() {
  return (
    <Suspense fallback={<PanelLoading variant="form" />}>
      <FreshState>
        <NewSkillGroupPageContent />
      </FreshState>
    </Suspense>
  );
}
