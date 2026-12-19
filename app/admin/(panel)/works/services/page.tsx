import type { Metadata } from "next";
import Link from "next/link";

import { requirePermission } from "@/lib/auth/dal";
import { repos } from "@/lib/data";
import EmptyState from "@/components/admin/ui/EmptyState";
import PageHeader from "@/components/admin/ui/PageHeader";
import { buttonVariants, tableClass, tableFrameClass, tdClass, thClass } from "@/components/admin/ui/styles";
import { cn } from "@/lib/utils";
import { Suspense } from "react";
import FreshState from "@/components/admin/ui/FreshState";
import PanelLoading from "@/app/admin/(panel)/loading";

export const metadata: Metadata = { title: "Services", robots: "noindex, nofollow, nocache" };

async function ServicesPageContent() {
  await requirePermission("editCollections");
  const groups = await repos.serviceGroups.listForAdmin();

  return (
    <div className="space-y-8">
      <PageHeader
        back={{ href: "/admin/works", label: "Works" }}
        title="Services"
        actions={
          <Link href="/admin/works/services/create" className={buttonVariants.primary}>
            New service group
          </Link>
        }
      />

      {groups.length === 0 ? (
        <EmptyState
          title="No service groups yet"
          description="Create a group, then add services to it."
          action={
            <Link href="/admin/works/services/create" className={buttonVariants.secondary}>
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
                  Services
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
                  <td className={`${tdClass} font-medium`}>{group.name}
                  <span className="mt-0.5 block text-xs text-muted-foreground s640:hidden">{group.services.length} services · {group.services.filter((service) => service.published).length} / {group.services.length} published</span>
                  </td>
                  <td className={`${tdClass} text-muted-foreground hidden s640:table-cell`}>{group.services.length}</td>
                  <td className={`${tdClass} text-muted-foreground hidden s640:table-cell`}>
                    {group.services.filter((service) => service.published).length} / {group.services.length}
                  </td>
                  <td className={`${tdClass} text-right`}>
                    <Link href={`/admin/works/services/${group.id}`} className={buttonVariants.small}>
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

export default function ServicesPage() {
  return (
    <Suspense fallback={<PanelLoading variant="table" />}>
      <FreshState>
        <ServicesPageContent />
      </FreshState>
    </Suspense>
  );
}
