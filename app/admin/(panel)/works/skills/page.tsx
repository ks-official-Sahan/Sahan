import type { Metadata } from "next";
import Link from "next/link";

import { countText } from "@/lib/admin/format";
import { requirePermission } from "@/lib/auth/dal";
import { repos } from "@/lib/data";
import EmptyState from "@/components/admin/ui/EmptyState";
import PageHeader from "@/components/admin/ui/PageHeader";
import { buttonVariants, linkClass, tableClass, tableFrameClass, tdClass, thClass } from "@/components/admin/ui/styles";
import { cn } from "@/lib/utils";
import { Suspense } from "react";
import FreshState from "@/components/admin/ui/FreshState";
import SkillsSkeleton from "./skeleton";

export const metadata: Metadata = { title: "Skills", robots: "noindex, nofollow, nocache" };

async function SkillsPageContent() {
  await requirePermission("editCollections");
  const groups = await repos.skillGroups.listForAdmin();

  return (
    <div className="space-y-8">
      <PageHeader
        back={{ href: "/admin/works", label: "Works" }}
        title="Skills"
        actions={
          <Link href="/admin/works/skills/create" className={buttonVariants.primary}>
            New skill group
          </Link>
        }
      />

      {groups.length === 0 ? (
        <EmptyState
          title="No skill groups yet"
          description="Create a group, then add skills to it."
          action={
            <Link href="/admin/works/skills/create" className={buttonVariants.secondary}>
              Create your first group
            </Link>
          }
        />
      ) : (
        <div className={tableFrameClass}>
          <table className={tableClass}>
            <thead className="border-b border-border bg-muted/40">
              <tr>
                <th scope="col" className={thClass}>
                  Group
                </th>
                <th scope="col" className={`${thClass} hidden s640:table-cell`}>
                  Key
                </th>
                <th scope="col" className={`${thClass} hidden s640:table-cell`}>
                  Skills
                </th>
                <th scope="col" className={`${thClass} hidden s640:table-cell`}>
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
                  <td className={`${tdClass} font-medium`}>{group.label}
                  <span className="mt-0.5 block text-xs text-muted-foreground s640:hidden">{group.key} · {countText(group.skills.length, "skill")}</span>
                  </td>
                  <td className={`${tdClass} text-muted-foreground hidden s640:table-cell`}>{group.key}</td>
                  <td className={`${tdClass} text-muted-foreground hidden s640:table-cell`}>{group.skills.length}</td>
                  <td className={`${tdClass} text-muted-foreground hidden s640:table-cell`}>
                    {group.skills.filter((skill) => skill.published).length} / {group.skills.length}
                  </td>
                  <td className={`${tdClass} text-right`}>
                    <Link href={`/admin/works/skills/${group.id}`} className={buttonVariants.small}>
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
    <Suspense fallback={<SkillsSkeleton />}>
      <FreshState>
        <SkillsPageContent />
      </FreshState>
    </Suspense>
  );
}
