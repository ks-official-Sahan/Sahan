import type { Metadata } from "next";
import { redirect } from "next/navigation";

import ActionForm, { Field, SubmitButton } from "@/components/admin/ui/ActionForm";
import PageHeader from "@/components/admin/ui/PageHeader";
import { cardClass } from "@/components/admin/ui/styles";
import { createServiceGroupAction } from "@/lib/actions/works";
import type { ActionState } from "@/lib/actions/state";
import { requirePermission } from "@/lib/auth/dal";
import { Suspense } from "react";
import FreshState from "@/components/admin/ui/FreshState";
import PanelLoading from "@/app/admin/(panel)/loading";

export const metadata: Metadata = { title: "New Service Group", robots: "noindex, nofollow, nocache" };

async function NewServiceGroupPageContent() {
  await requirePermission("editCollections");

  async function create(previous: ActionState, formData: FormData): Promise<ActionState> {
    "use server";
    const result = await createServiceGroupAction(previous, formData);
    if (result.ok) redirect("/admin/works/services");
    return result;
  }

  return (
    <div className="w-full max-w-2xl space-y-6">
      <PageHeader
        back={{ href: "/admin/works/services", label: "Services" }}
        title="New service group"
        description="Add services to it after creating the group."
      />

      <ActionForm action={create} className={`${cardClass} space-y-4`}>
        <Field label="Name" name="name" required placeholder="e.g. Development" />
        <SubmitButton pendingLabel="Creating…">Create group</SubmitButton>
      </ActionForm>
    </div>
  );
}

export default function NewServiceGroupPage() {
  return (
    <Suspense fallback={<PanelLoading variant="form" />}>
      <FreshState>
        <NewServiceGroupPageContent />
      </FreshState>
    </Suspense>
  );
}
