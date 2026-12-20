import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import ActionForm, { ConfirmSubmitButton, SubmitButton } from "@/components/admin/ui/ActionForm";
import ProjectForm, { type EditableProject } from "@/components/admin/works/ProjectForm";
import PageHeader from "@/components/admin/ui/PageHeader";
import { badgeClass, badgeSuccessClass, cardClass } from "@/components/admin/ui/styles";
import {
  deleteProjectAction,
  featureProjectAction,
  livePreviewProjectAction,
  publishProjectAction,
  updateProjectAction,
} from "@/lib/actions/works";
import type { ActionState } from "@/lib/actions/state";
import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { repos } from "@/lib/data";
import type { ProjectImage, ProjectLink } from "@/types/project";
import { Suspense } from "react";
import FreshState from "@/components/admin/ui/FreshState";
import ProjectFormSkeleton from "../new/skeleton";

export const metadata: Metadata = { title: "Edit Project", robots: "noindex, nofollow, nocache" };

async function EditProjectPageContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requirePermission("editCollections");

  const project = await repos.projects.find(id);
  if (!project) notFound();

  const canPublish = hasPermission(user, "publishCollections");

  async function update(previous: ActionState, formData: FormData): Promise<ActionState> {
    "use server";
    const result = await updateProjectAction(previous, formData);
    if (result.ok) redirect("/admin/works/projects");
    return result;
  }

  async function remove(previous: ActionState, formData: FormData): Promise<ActionState> {
    "use server";
    const result = await deleteProjectAction(previous, formData);
    if (result.ok) redirect("/admin/works/projects");
    return result;
  }

  const editable: EditableProject = {
    id: project.id,
    updatedAt: project.updatedAt.toISOString(),
    slug: project.slug,
    title: project.title,
    tagline: project.tagline,
    description: project.description,
    role: project.role,
    organization: project.organization ?? "",
    organizationUrl: project.organizationUrl ?? "",
    category: project.category as EditableProject["category"],
    status: project.status as EditableProject["status"],
    platforms: project.platforms as EditableProject["platforms"],
    tech: project.tech,
    year: project.year,
    image: (project.image as unknown as ProjectImage | null) ?? null,
    gallery: Array.isArray(project.gallery) ? (project.gallery as unknown as ProjectImage[]) : [],
    links: (project.links as unknown as ProjectLink[]) ?? [],
  };

  const sidePanel = (
    <div className={cardClass}>
      <h2 className="mb-3 text-sm font-semibold">Status</h2>
      {canPublish ? (
        <div className="space-y-2">
          <ActionForm action={publishProjectAction} className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="id" value={project.id} />
            <input type="hidden" name="publish" value={project.published ? "false" : "true"} />
            <SubmitButton variant="secondary" pendingLabel="Working…">
              {project.published ? "Unpublish" : "Publish"}
            </SubmitButton>
            <span className={project.published ? badgeSuccessClass : badgeClass}>{project.published ? "Published" : "Draft"}</span>
          </ActionForm>
          <ActionForm action={featureProjectAction} className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="id" value={project.id} />
            <input type="hidden" name="featured" value={project.featured ? "false" : "true"} />
            <SubmitButton variant="secondary" pendingLabel="Working…">
              {project.featured ? "Unfeature" : "Feature"}
            </SubmitButton>
            {project.featured ? <span className={badgeClass}>Featured</span> : null}
          </ActionForm>
          <ActionForm action={livePreviewProjectAction} className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="id" value={project.id} />
            <input type="hidden" name="livePreview" value={project.livePreview ? "false" : "true"} />
            <SubmitButton variant="secondary" pendingLabel="Working…">
              {project.livePreview ? "Hide live preview" : "Show live preview"}
            </SubmitButton>
            <span className={badgeClass}>{project.livePreview ? "Live preview on" : "Live preview off"}</span>
          </ActionForm>
        </div>
      ) : (
        <span className={project.published ? badgeSuccessClass : badgeClass}>{project.published ? "Published" : "Draft"}</span>
      )}

      {canPublish ? (
        <ActionForm action={remove} className="mt-4 border-t border-border pt-4">
          <input type="hidden" name="id" value={project.id} />
          <ConfirmSubmitButton
            variant="danger"
            pendingLabel="Deleting…"
            className="w-full"
            confirmMessage={`Delete "${project.title}"? This cannot be undone.`}
          >
            Delete project
          </ConfirmSubmitButton>
        </ActionForm>
      ) : null}
    </div>
  );

  return (
    <div className="w-full space-y-6">
      <PageHeader
        back={{ href: "/admin/works/projects", label: "Projects" }}
        title={project.title}
        description={`/works/${project.slug}`}
      />

      {/* A newer version from the server (a save here or elsewhere) replaces whatever the form held, even on browser Back. */}
      <ProjectForm key={editable.updatedAt} action={update} project={editable} sidePanel={sidePanel} />
    </div>
  );
}

export default function EditProjectPage(props: Parameters<typeof EditProjectPageContent>[0]) {
  return (
    <Suspense fallback={<ProjectFormSkeleton />}>
      <FreshState>
        <EditProjectPageContent {...props} />
      </FreshState>
    </Suspense>
  );
}
