import type { Metadata } from "next";
import Link from "next/link";

import ActionForm, { SubmitButton } from "@/components/admin/ui/ActionForm";
import { featureProjectAction, publishProjectAction, reorderProjectAction } from "@/lib/actions/works";
import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { repos } from "@/lib/data";
import EmptyState from "@/components/admin/ui/EmptyState";
import PageHeader from "@/components/admin/ui/PageHeader";
import { badgeClass, badgeSuccessClass, buttonVariants, linkClass, tableClass, tdClass, thClass } from "@/components/admin/ui/styles";
import { cn } from "@/lib/utils";
import { Suspense } from "react";
import PanelLoading from "@/app/admin/(panel)/loading";

export const metadata: Metadata = { title: "Projects", robots: "noindex, nofollow, nocache" };

async function ProjectsPageContent() {
  const user = await requirePermission("editCollections");
  // publishCollections gates publish/feature/reorder (authorizeAction inside
  // each action) but not editCollections, which only covers create/update —
  // an EDITOR has the latter without the former, so these controls are
  // hidden rather than rendered disabled-on-submit.
  const canPublish = hasPermission(user, "publishCollections");

  const projects = await repos.projects.listForAdmin();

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
        <div className="relative overflow-x-auto rounded-2xl border border-border bg-card">
          <table className={cn(tableClass, "min-w-0 s640:min-w-[40rem]")}>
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
            <tbody className="divide-y divide-border">
              {projects.map((project, index) => (
                <tr key={project.id} className="hover:bg-muted/40">
                  <td className={tdClass}>
                    <Link href={`/admin/works/projects/${project.id}`} className={linkClass}>
                      {project.title}
                    </Link>
                    <span className="mt-0.5 block text-xs text-muted-foreground lg:hidden">{project.category} · {project.status}</span>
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
                    {canPublish ? (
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
                    ) : project.featured ? (
                      <span className={badgeClass}>Featured</span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className={`${tdClass} hidden lg:table-cell`}>
                    {canPublish ? (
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
                        {index === projects.length - 1 ? (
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
                    ) : null}
                  </td>
                  <td className={`${tdClass} text-right`}>
                    <Link href={`/admin/works/projects/${project.id}`} className={buttonVariants.small}>
                      Edit
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function ProjectsPage() {
  return (
    <Suspense fallback={<PanelLoading variant="table" />}>
      <ProjectsPageContent />
    </Suspense>
  );
}
