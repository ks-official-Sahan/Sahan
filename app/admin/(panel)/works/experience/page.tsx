import type { Metadata } from "next";
import Link from "next/link";

import ActionForm, { SubmitButton } from "@/components/admin/ui/ActionForm";
import { publishExperienceAction, reorderExperienceAction } from "@/lib/actions/works";
import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { repos } from "@/lib/data";
import EmptyState from "@/components/admin/ui/EmptyState";
import PageHeader from "@/components/admin/ui/PageHeader";
import { badgeClass, badgeSuccessClass, buttonVariants, linkClass, tableClass, tdClass, thClass } from "@/components/admin/ui/styles";
import { Suspense } from "react";
import PanelLoading from "@/app/admin/(panel)/loading";

export const metadata: Metadata = { title: "Experience", robots: "noindex, nofollow, nocache" };

async function ExperiencePageContent() {
  const user = await requirePermission("editCollections");
  const canPublish = hasPermission(user, "publishCollections");

  const experiences = await repos.experiences.listForAdmin();

  return (
    <div className="mx-auto w-full max-w-6xl space-y-8">
      <PageHeader
        back={{ href: "/admin/works", label: "Works" }}
        title="Experience"
        actions={
          <Link href="/admin/works/experience/new" className={buttonVariants.primary}>
            Add experience
          </Link>
        }
      />

      {experiences.length === 0 ? (
        <EmptyState
          title="No experience entries yet"
          description="Create your first work history entry."
          action={
            <Link href="/admin/works/experience/new" className={buttonVariants.secondary}>
              Create your first entry
            </Link>
          }
        />
      ) : (
        <div className="relative overflow-x-auto rounded-2xl border border-border bg-card shadow-[var(--admin-lift)]">
          <table className={tableClass}>
            <thead className="border-b border-border bg-muted/40">
              <tr>
                <th scope="col" className={thClass}>
                  Company
                </th>
                <th scope="col" className={thClass}>
                  Role
                </th>
                <th scope="col" className={thClass}>
                  Period
                </th>
                <th scope="col" className={thClass}>
                  Type
                </th>
                <th scope="col" className={thClass}>
                  Published
                </th>
                <th scope="col" className={thClass}>
                  Order
                </th>
                <th scope="col" className={thClass}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {experiences.map((exp, index) => (
                <tr key={exp.id} className="hover:bg-muted/40">
                  <td className={tdClass}>
                    <Link href={`/admin/works/experience/${exp.id}`} className={linkClass}>
                      {exp.company}
                    </Link>
                  </td>
                  <td className={tdClass}>{exp.role}</td>
                  <td className={`${tdClass} text-muted-foreground`}>{exp.period}</td>
                  <td className={`${tdClass} capitalize`}>{exp.type}</td>
                  <td className={tdClass}>
                    <div className="flex items-center gap-2 whitespace-nowrap">
                      <span className={exp.published ? badgeSuccessClass : badgeClass}>{exp.published ? "Published" : "Draft"}</span>
                      {canPublish ? (
                        <ActionForm action={publishExperienceAction} showMessage={false}>
                          <input type="hidden" name="id" value={exp.id} />
                          <input type="hidden" name="publish" value={exp.published ? "false" : "true"} />
                          <SubmitButton variant="small" pendingLabel="…">
                            {exp.published ? "Unpublish" : "Publish"}
                          </SubmitButton>
                        </ActionForm>
                      ) : null}
                    </div>
                  </td>
                  <td className={tdClass}>
                    {canPublish ? (
                      <div className="flex items-center gap-1">
                        {index === 0 ? (
                          <button type="button" disabled aria-hidden className={`${buttonVariants.small} opacity-30`}>
                            ↑
                          </button>
                        ) : (
                          <ActionForm action={reorderExperienceAction} showMessage={false}>
                            <input type="hidden" name="id" value={exp.id} />
                            <input type="hidden" name="direction" value="up" />
                            <SubmitButton variant="small" pendingLabel="…">
                              <span aria-hidden>↑</span>
                              <span className="sr-only">Move {exp.company} up</span>
                            </SubmitButton>
                          </ActionForm>
                        )}
                        {index === experiences.length - 1 ? (
                          <button type="button" disabled aria-hidden className={`${buttonVariants.small} opacity-30`}>
                            ↓
                          </button>
                        ) : (
                          <ActionForm action={reorderExperienceAction} showMessage={false}>
                            <input type="hidden" name="id" value={exp.id} />
                            <input type="hidden" name="direction" value="down" />
                            <SubmitButton variant="small" pendingLabel="…">
                              <span aria-hidden>↓</span>
                              <span className="sr-only">Move {exp.company} down</span>
                            </SubmitButton>
                          </ActionForm>
                        )}
                      </div>
                    ) : null}
                  </td>
                  <td className={`${tdClass} text-right`}>
                    <Link href={`/admin/works/experience/${exp.id}`} className={buttonVariants.small}>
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

export default function ExperiencePage() {
  return (
    <Suspense fallback={<PanelLoading />}>
      <ExperiencePageContent />
    </Suspense>
  );
}
