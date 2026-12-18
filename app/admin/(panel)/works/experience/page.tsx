import type { Metadata } from "next";
import Link from "next/link";

import ActionForm, { SubmitButton } from "@/components/admin/ui/ActionForm";
import { publishExperienceAction, reorderExperienceAction } from "@/lib/actions/works";
import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { repos } from "@/lib/data";
import EmptyState from "@/components/admin/ui/EmptyState";
import FlipBody from "@/components/admin/ui/FlipBody";
import PageHeader from "@/components/admin/ui/PageHeader";
import { badgeClass, badgeSuccessClass, buttonVariants, linkClass, tableClass, tableFrameClass, tdClass, thClass } from "@/components/admin/ui/styles";
import { cn } from "@/lib/utils";
import { Suspense } from "react";
import FreshState from "@/components/admin/ui/FreshState";
import PanelLoading from "@/app/admin/(panel)/loading";

export const metadata: Metadata = { title: "Experience", robots: "noindex, nofollow, nocache" };

async function ExperiencePageContent() {
  const user = await requirePermission("editCollections");
  const canPublish = hasPermission(user, "publishCollections");

  const experiences = await repos.experiences.listForAdmin();

  return (
    <div className="space-y-8">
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
        <div className={tableFrameClass}>
          <table className={tableClass}>
            <thead className="border-b border-border bg-muted/40">
              <tr>
                <th scope="col" className={thClass}>
                  Company
                </th>
                <th scope="col" className={`${thClass} hidden s640:table-cell`}>
                  Role
                </th>
                <th scope="col" className={`${thClass} hidden s640:table-cell`}>
                  Period
                </th>
                <th scope="col" className={`${thClass} hidden s640:table-cell`}>
                  Type
                </th>
                <th scope="col" className={thClass}>
                  Published
                </th>
                <th scope="col" className={`${thClass} hidden s640:table-cell`}>
                  Order
                </th>
                <th scope="col" className={thClass}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <FlipBody className="divide-y divide-border">
              {experiences.map((exp, index) => (
                <tr key={exp.id} data-flip={exp.id} className="hover:bg-muted/40">
                  <td className={tdClass}>
                    <Link href={`/admin/works/experience/${exp.id}`} className={linkClass}>
                      {exp.company}
                    </Link>
                    <span className="mt-0.5 block text-xs text-muted-foreground s640:hidden">{exp.role} · {exp.period}</span>
                    {canPublish ? (
                      <div className="mt-2 s640:hidden">
                        <OrderControl exp={exp} index={index} count={experiences.length} canPublish={canPublish} />
                      </div>
                    ) : null}
                  </td>
                  <td className={`${tdClass} hidden s640:table-cell`}>{exp.role}</td>
                  <td className={`${tdClass} text-muted-foreground hidden s640:table-cell`}>{exp.period}</td>
                  <td className={`${tdClass} capitalize hidden s640:table-cell`}>{exp.type}</td>
                  <td className={tdClass}>
                    <div className="flex items-center gap-2 s640:whitespace-nowrap flex-wrap">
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
                  <td className={`${tdClass} hidden s640:table-cell`}>
                    <OrderControl exp={exp} index={index} count={experiences.length} canPublish={canPublish} />
                  </td>
                  <td className={`${tdClass} text-right`}>
                    <Link href={`/admin/works/experience/${exp.id}`} className={buttonVariants.small}>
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
  );
}

type Experience = Awaited<ReturnType<typeof repos.experiences.listForAdmin>>[number];

function OrderControl({ exp, index, count, canPublish }: { exp: Experience; index: number; count: number; canPublish: boolean }) {
  if (!canPublish) return null;
  return (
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
      {index === count - 1 ? (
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
  );
}

export default function ExperiencePage() {
  return (
    <Suspense fallback={<PanelLoading variant="table" />}>
      <FreshState>
        <ExperiencePageContent />
      </FreshState>
    </Suspense>
  );
}
