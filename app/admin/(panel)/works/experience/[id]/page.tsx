import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import ActionForm, { ConfirmSubmitButton, SubmitButton } from "@/components/admin/ui/ActionForm";
import ExperienceForm, { type EditableExperience } from "@/components/admin/works/ExperienceForm";
import PageHeader from "@/components/admin/ui/PageHeader";
import { badgeClass, badgeSuccessClass, cardClass } from "@/components/admin/ui/styles";
import {
  deleteExperienceAction,
  publishExperienceAction,
  updateExperienceAction,
} from "@/lib/actions/works";
import type { ActionState } from "@/lib/actions/state";
import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { repos } from "@/lib/data";
import { Suspense } from "react";
import FreshState from "@/components/admin/ui/FreshState";
import PanelLoading from "@/app/admin/(panel)/loading";

export const metadata: Metadata = { title: "Edit Experience Entry", robots: "noindex, nofollow, nocache" };

async function EditExperiencePageContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requirePermission("editCollections");

  const experience = await repos.experiences.find(id);
  if (!experience) notFound();

  const canPublish = hasPermission(user, "publishCollections");

  async function update(previous: ActionState, formData: FormData): Promise<ActionState> {
    "use server";
    const result = await updateExperienceAction(previous, formData);
    if (result.ok) redirect("/admin/works/experience");
    return result;
  }

  async function remove(previous: ActionState, formData: FormData): Promise<ActionState> {
    "use server";
    const result = await deleteExperienceAction(previous, formData);
    if (result.ok) redirect("/admin/works/experience");
    return result;
  }

  const editable: EditableExperience = {
    id: experience.id,
    updatedAt: experience.updatedAt.toISOString(),
    company: experience.company,
    companyUrl: experience.companyUrl ?? "",
    role: experience.role,
    period: experience.period,
    type: experience.type as EditableExperience["type"],
    location: experience.location ?? "",
    highlights: experience.highlights,
    current: experience.current,
  };

  const sidePanel = (
    <div className={cardClass}>
      <h2 className="mb-3 text-sm font-semibold">Status</h2>
      {canPublish ? (
        <ActionForm action={publishExperienceAction} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="id" value={experience.id} />
          <input type="hidden" name="publish" value={experience.published ? "false" : "true"} />
          <SubmitButton variant="secondary" pendingLabel="Working…">
            {experience.published ? "Unpublish" : "Publish"}
          </SubmitButton>
          <span className={experience.published ? badgeSuccessClass : badgeClass}>{experience.published ? "Published" : "Draft"}</span>
        </ActionForm>
      ) : (
        <span className={experience.published ? badgeSuccessClass : badgeClass}>{experience.published ? "Published" : "Draft"}</span>
      )}

      {canPublish ? (
        <ActionForm action={remove} className="mt-4 border-t border-border pt-4">
          <input type="hidden" name="id" value={experience.id} />
          <ConfirmSubmitButton
            variant="danger"
            pendingLabel="Deleting…"
            className="w-full"
            confirmMessage={`Delete the ${experience.company} entry? This cannot be undone.`}
          >
            Delete entry
          </ConfirmSubmitButton>
        </ActionForm>
      ) : null}
    </div>
  );

  return (
    <div className="w-full max-w-6xl space-y-6">
      <PageHeader
        back={{ href: "/admin/works/experience", label: "Experience" }}
        title={experience.company}
        description={experience.role}
      />

      {/* A newer version from the server (a save here or elsewhere) replaces whatever the form held, even on browser Back. */}
      <ExperienceForm key={editable.updatedAt} action={update} experience={editable} sidePanel={sidePanel} />
    </div>
  );
}

export default function EditExperiencePage(props: Parameters<typeof EditExperiencePageContent>[0]) {
  return (
    <Suspense fallback={<PanelLoading variant="formAside" />}>
      <FreshState>
        <EditExperiencePageContent {...props} />
      </FreshState>
    </Suspense>
  );
}
