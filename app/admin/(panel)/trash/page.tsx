import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PurgeTrashForm, RestoreTrashForm } from "@/components/admin/trash/TrashForms";
import EmptyState from "@/components/admin/ui/EmptyState";
import PageHeader from "@/components/admin/ui/PageHeader";
import { tableClass, tableFrameClass, tdClass, thClass } from "@/components/admin/ui/styles";
import { cn } from "@/lib/utils";
import { formatDateTime, relativeTime } from "@/lib/admin/format";
import { hasPermission, requireUser } from "@/lib/auth/dal";
import { repos } from "@/lib/data";
import { daysLeft, TRASH_DAYS, TRASH_ENTITIES, TRASH_LABEL, TRASH_PERMISSION } from "@/lib/trash/policy";
import FreshState from "@/components/admin/ui/FreshState";
import PanelLoading from "@/app/admin/(panel)/loading";

export const metadata: Metadata = { title: "Trash" };

/** The trash is small by design (TRASH_DAYS); one bounded read covers it. */
const TRASH_SHOWN = 200;

// Read outside the component: a server render is one request, and this is its clock.
const clock = () => Date.now();

async function TrashPageContent() {
  const actor = await requireUser();
  const mine = new Set(TRASH_ENTITIES.filter((entity) => hasPermission(actor, TRASH_PERMISSION[entity])));
  if (mine.size === 0) notFound();

  const nowMs = clock();
  const items = (await repos.trash.list(TRASH_SHOWN)).filter((item) => mine.has(item.entityType));

  return (
    <div className="space-y-8">
      <PageHeader
        title="Trash"
        description={`Deleted posts, media and works entries stay here for ${TRASH_DAYS} days, then go for good. Restore puts an item back as it was.`}
      />

      {items.length === 0 ? (
        <EmptyState title="The trash is empty" description="Items you delete show up here." />
      ) : (
        <div className={tableFrameClass}>
          <table className={tableClass}>
            <thead className="border-b border-border">
              <tr>
                <th scope="col" className={thClass}>Item</th>
                <th scope="col" className={`${thClass} hidden s640:table-cell`}>Type</th>
                <th scope="col" className={`${thClass} hidden s640:table-cell`}>Deleted</th>
                <th scope="col" className={`${thClass} hidden s640:table-cell`}>Goes in</th>
                <th scope="col" className={thClass}><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.map((item) => {
                const left = daysLeft(item.deletedAt, nowMs);
                return (
                  <tr key={item.id} className="hover:bg-muted/40">
                    <td className={`${tdClass} max-w-xs truncate font-medium`} title={item.label}>{item.label}<span className="mt-0.5 block text-xs text-muted-foreground s640:hidden">{TRASH_LABEL[item.entityType]} · {left === 1 ? "1 day" : `${left} days`}</span></td>
                    <td className={`${tdClass} hidden s640:table-cell`}>{TRASH_LABEL[item.entityType]}</td>
                    <td className={`${tdClass} tabular-nums hidden s640:table-cell`} title={formatDateTime(item.deletedAt)}>{relativeTime(item.deletedAt, nowMs)}</td>
                    <td className={`${tdClass} tabular-nums hidden s640:table-cell`}>{left === 1 ? "1 day" : `${left} days`}</td>
                    <td className={`${tdClass} text-right`}>
                      <div className="flex justify-end gap-2">
                        <RestoreTrashForm id={item.id} />
                        <PurgeTrashForm id={item.id} label={item.label} />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function TrashPage() {
  return (
    <Suspense fallback={<PanelLoading variant="table" />}>
      <FreshState>
        <TrashPageContent />
      </FreshState>
    </Suspense>
  );
}
