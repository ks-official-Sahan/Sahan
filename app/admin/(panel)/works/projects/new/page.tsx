import type { Metadata } from "next";
import { redirect } from "next/navigation";

import ProjectForm from "@/components/admin/works/ProjectForm";
import PageHeader from "@/components/admin/ui/PageHeader";
import { createProjectAction } from "@/lib/actions/works";
import type { ActionState } from "@/lib/actions/state";
import { requirePermission } from "@/lib/auth/dal";
import { Suspense } from "react";
import FreshState from "@/components/admin/ui/FreshState";
import PanelLoading from "@/app/admin/(panel)/loading";

export const metadata: Metadata = { title: "New Project", robots: "noindex, nofollow, nocache" };

async function NewProjectPageContent() {
  await requirePermission("editCollections");

  async function create(previous: ActionState, formData: FormData): Promise<ActionState> {
    "use server";
    const result = await createProjectAction(previous, formData);
    if (result.ok) redirect("/admin/works/projects");
    return result;
  }

  return (
    <div className="w-full space-y-6">
      <PageHeader
        back={{ href: "/admin/works/projects", label: "Projects" }}
        title="New project"
        description="Create a portfolio project. It is saved unpublished."
      />

      <ProjectForm action={create} />
    </div>
  );
}

export default function NewProjectPage() {
  return (
    <Suspense fallback={<PanelLoading variant="formAside" />}>
      <FreshState>
        <NewProjectPageContent />
      </FreshState>
    </Suspense>
  );
}
