import type { Metadata } from "next";
import Link from "next/link";

import { TrainingControl, TrainingFilterSelect } from "@/components/admin/chatbot/TrainingControl";
import ActionForm, { SubmitButton } from "@/components/admin/ui/ActionForm";
import { featureProjectAction, publishProjectAction, reorderProjectAction } from "@/lib/actions/works";
import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { matchesTraining, parseTrainingFilter } from "@/lib/chatbot/knowledge/tags";
import { trainingFor } from "@/lib/chatbot/knowledge/training";
import { repos } from "@/lib/data";
import EmptyState from "@/components/admin/ui/EmptyState";
import FlipBody from "@/components/admin/ui/FlipBody";
import PageHeader from "@/components/admin/ui/PageHeader";
import { badgeClass, badgeSuccessClass, buttonVariants, linkClass, tableClass, tableFrameClass, tdClass, thClass } from "@/components/admin/ui/styles";
import { cn } from "@/lib/utils";
import { Suspense } from "react";
import FreshState from "@/components/admin/ui/FreshState";
import ProjectsSkeleton from "./skeleton";

export const metadata: Metadata = { title: "Projects", robots: "noindex, nofollow, nocache" };

interface PageProps {
  searchParams: Promise<{ training?: string | string[] }>;
}

async function ProjectsPageContent({ searchParams }: PageProps) {
  const user = await requirePermission("editCollections");
  // publishCollections gates publish/feature/reorder (authorizeAction inside
  // each action) but not editCollections, which only covers create/update —
  // an EDITOR has the latter without the former, so these controls are
  // hidden rather than rendered disabled-on-submit.
  const canPublish = hasPermission(user, "publishCollections");

  const canTrain = hasPermission(user, "manageChatbotTraining");
  const filter = parseTrainingFilter((await searchParams).training);
  const [projects, training] = await Promise.all([repos.projects.listForAdmin(), trainingFor("work")]);
  // The index is the place in the whole list, which the order buttons need.
  const shown = projects.map((project, index) => ({ project, index })).filter((item) => matchesTraining(training, item.project.id, filter));

  return (
    <div className="space-y-8">
      <PageHeader
        back={{ href: "/admin/works", label: "Works" }}
        title="Projects"
        actions={
          <Link href="/admin/works/projects/new" className={buttonVariants.primary}>
            Add project
          </Link>
        }
      />

      {projects.length === 0 ? (
        <EmptyState
          title="No projects yet"
          description="Create your first portfolio project."
          action={
            <Link href="/admin/works/projects/new" className={buttonVariants.secondary}>
              Create your first project
            </Link>
          }
        />
      ) : (
        <div className="space-y-4">
        <TrainingFilterSelect value={filter} />
        {shown.length === 0 ? (
          <EmptyState title="Nothing matches" description="Try another training filter." />
        ) : (
        <div className={tableFrameClass}>
          <table className={tableClass}>
            <thead className="border-b border-border bg-muted/40">
              <tr>
                <th scope="col" className={thClass}>
                  Title
                </th>
                <th scope="col" className={`${thClass} hidden lg:table-cell`}>
                  Category
                </th>
                <th scope="col" className={`${thClass} hidden lg:table-cell`}>
                  Status
                </th>
                <th scope="col" className={thClass}>
                  Published
                </th>
                <th scope="col" className={`${thClass} hidden s640:table-cell`}>
                  Featured
                </th>
                <th scope="col" className={`${thClass} hidden lg:table-cell`}>
                  Order
                </th>
                <th scope="col" className={thClass}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <FlipBody className="divide-y divide-border">
              {shown.map(({ project, index }) => (
                <tr key={project.id} data-flip={project.id} className="hover:bg-muted/40">
                  <td className={tdClass}>
                    <Link href={`/admin/works/projects/${project.id}`} className={linkClass}>
                      {project.title}
                    </Link>
                    <span className="mt-0.5 block text-xs text-muted-foreground lg:hidden">{project.category} · {project.status}</span>
                    <TrainingControl kind="work" refId={project.id} name={project.title} status={training[project.id]} canManage={canTrain} canAdd={project.published} className="mt-2" />
                    {canPublish ? (
                      <div className="mt-2 flex flex-wrap items-center gap-2 lg:hidden">
                        <div className="s640:hidden">
                          <FeatureControl project={project} canPublish={canPublish} />
                        </div>
                        <OrderControl project={project} index={index} count={projects.length} canPublish={canPublish} />
                      </div>
                    ) : null}
                  </td>
                  <td className={`${tdClass} text-muted-foreground hidden lg:table-cell`}>{project.category}</td>
                  <td className={`${tdClass} text-muted-foreground hidden lg:table-cell`}>{project.status}</td>
                  <td className={tdClass}>
                    {canPublish ? (
                      <div className="flex flex-wrap items-center gap-2 s640:flex-nowrap s640:whitespace-nowrap">
                        <span className={project.published ? badgeSuccessClass : badgeClass}>
                          {project.published ? "Published" : "Draft"}
                        </span>
                        <ActionForm action={publishProjectAction} showMessage={false}>
                          <input type="hidden" name="id" value={project.id} />
                          <input type="hidden" name="publish" value={project.published ? "false" : "true"} />
                          <SubmitButton variant="small" pendingLabel="…">
                            {project.published ? "Unpublish" : "Publish"}
                          </SubmitButton>
                        </ActionForm>
                      </div>
                    ) : (
                      <span className={project.published ? badgeSuccessClass : badgeClass}>
                        {project.published ? "Published" : "Draft"}
                      </span>
                    )}
                  </td>
                  <td className={`${tdClass} hidden s640:table-cell`}>
                    <FeatureControl project={project} canPublish={canPublish} />
                  </td>
                  <td className={`${tdClass} hidden lg:table-cell`}>
                    <OrderControl project={project} index={index} count={projects.length} canPublish={canPublish} />
                  </td>
                  <td className={`${tdClass} text-right`}>
                    <Link href={`/admin/works/projects/${project.id}`} className={buttonVariants.small}>
                      Edit
                    </Link>
                  </td>
                </tr>
              ))}
            </FlipBody>
          </table>
        </div>
        )}
        </div>
      )}
    </div>
  );
}

type Project = Awaited<ReturnType<typeof repos.projects.listForAdmin>>[number];

function FeatureControl({ project, canPublish }: { project: Project; canPublish: boolean }) {
  if (!canPublish) {
    return project.featured ? <span className={badgeClass}>Featured</span> : <span className="text-muted-foreground">—</span>;
  }
  return (
    <div className="flex flex-wrap items-center gap-2 s640:flex-nowrap s640:whitespace-nowrap">
      {project.featured ? <span className={badgeClass}>Featured</span> : null}
      <ActionForm action={featureProjectAction} showMessage={false}>
        <input type="hidden" name="id" value={project.id} />
        <input type="hidden" name="featured" value={project.featured ? "false" : "true"} />
        <SubmitButton variant="small" pendingLabel="…">
          {project.featured ? "Unfeature" : "Feature"}
        </SubmitButton>
      </ActionForm>
    </div>
  );
}

function OrderControl({ project, index, count, canPublish }: { project: Project; index: number; count: number; canPublish: boolean }) {
  if (!canPublish) return null;
  return (
    <div className="flex items-center gap-1">
      {index === 0 ? (
        <button type="button" disabled aria-hidden className={`${buttonVariants.small} opacity-30`}>
          ↑
        </button>
      ) : (
        <ActionForm action={reorderProjectAction} showMessage={false}>
          <input type="hidden" name="id" value={project.id} />
          <input type="hidden" name="direction" value="up" />
          <SubmitButton variant="small" pendingLabel="…">
            <span aria-hidden>↑</span>
            <span className="sr-only">Move {project.title} up</span>
          </SubmitButton>
        </ActionForm>
      )}
      {index === count - 1 ? (
        <button type="button" disabled aria-hidden className={`${buttonVariants.small} opacity-30`}>
          ↓
        </button>
      ) : (
        <ActionForm action={reorderProjectAction} showMessage={false}>
          <input type="hidden" name="id" value={project.id} />
          <input type="hidden" name="direction" value="down" />
          <SubmitButton variant="small" pendingLabel="…">
            <span aria-hidden>↓</span>
            <span className="sr-only">Move {project.title} down</span>
          </SubmitButton>
        </ActionForm>
      )}
    </div>
  );
}

export default function ProjectsPage(props: PageProps) {
  return (
    <Suspense fallback={<ProjectsSkeleton />}>
      <FreshState>
        <ProjectsPageContent {...props} />
      </FreshState>
    </Suspense>
  );
}
