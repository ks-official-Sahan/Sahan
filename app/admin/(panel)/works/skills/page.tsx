import type { Metadata } from "next";
import Link from "next/link";

import { requirePermission } from "@/lib/auth/dal";
import { repos } from "@/lib/data";
import EmptyState from "@/components/admin/ui/EmptyState";
import { buttonVariants, tableClass, tdClass, thClass } from "@/components/admin/ui/styles";
import { Suspense } from "react";
import PanelLoading from "@/app/admin/(panel)/loading";

export const metadata: Metadata = { title: "Skills", robots: "noindex, nofollow, nocache" };

async function SkillsPageContent() {
  await requirePermission("editCollections");
  const groups = await repos.skillGroups.listForAdmin();

  return (
    <div className="mx-auto w-full max-w-6xl space-y-8">
      <Link href="/admin/works" className="text-sm text-muted-foreground hover:text-foreground">
        ← Back to Works
      </Link>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Skills</h1>
          <p className="mt-1 text-sm text-muted-foreground">Manage skill groups and the skills inside them</p>
        </div>
        <Link href="/admin/works/skills/create" className={buttonVariants.primary}>
          New Skill Group
        </Link>
      </div>

      {groups.length === 0 ? (
        <EmptyState
          title="No skill groups yet"
          description="Create a group, then add skills to it."
          action={
            <Link href="/admin/works/skills/create" className={buttonVariants.primary}>
              Create your first group
            </Link>
          }
        />
      ) : (
        <div className="relative overflow-x-auto rounded-2xl border border-border bg-card shadow-[var(--admin-lift)]">
          <table className={tableClass}>
            <thead className="border-b border-border bg-muted/40">
              <tr>
                <th scope="col" className={thClass}>
                  Group
                </th>
                <th scope="col" className={thClass}>
                  Key
                </th>
                <th scope="col" className={thClass}>
                  Skills
                </th>
                <th scope="col" className={thClass}>
                  Published
                </th>
                <th scope="col" className={thClass}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {groups.map((group) => (
                <tr key={group.id} className="hover:bg-muted/40">
                  <td className={`${tdClass} font-medium`}>{group.label}</td>
                  <td className={`${tdClass} text-muted-foreground`}>{group.key}</td>
                  <td className={`${tdClass} text-muted-foreground`}>{group.skills.length}</td>
                  <td className={`${tdClass} text-muted-foreground`}>
                    {group.skills.filter((skill) => skill.published).length} / {group.skills.length}
                  </td>
                  <td className={`${tdClass} text-right`}>
                    <Link
                      href={`/admin/works/skills/${group.id}`}
                      className="text-sm font-medium text-primary hover:underline"
                    >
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

export default function SkillsPage() {
  return (
    <Suspense fallback={<PanelLoading />}>
      <SkillsPageContent />
    </Suspense>
  );
}
