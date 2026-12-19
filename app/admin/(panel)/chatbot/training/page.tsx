import { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { requirePermission } from "@/lib/auth/dal";
import { listTrainingEntries } from "@/lib/chatbot/training-queries";
import EmptyState from "@/components/admin/ui/EmptyState";
import PageHeader from "@/components/admin/ui/PageHeader";
import { badgeClass, buttonVariants, linkClass, tableClass, tableFrameClass, tdClass, thClass } from "@/components/admin/ui/styles";
import { cn } from "@/lib/utils";
import FreshState from "@/components/admin/ui/FreshState";
import PanelLoading from "@/app/admin/(panel)/loading";

export const metadata: Metadata = {
  title: "Training Data",
  robots: "noindex, nofollow, nocache",
};

async function TrainingPageContent() {
  await requirePermission("manageChatbotTraining");

  const entries = await listTrainingEntries({ limit: 100 });

  return (
    <div className="space-y-8">
      <PageHeader
        title="Training Data"
        description="Create FAQ entries and training examples to improve chatbot responses."
        actions={
          <Link href="/admin/chatbot/training/new" className={buttonVariants.primary}>
            Add Training Entry
          </Link>
        }
      />

      {entries.length === 0 ? (
        <EmptyState
          title="No training entries yet"
          description="Add an FAQ or training example to improve chatbot responses."
          action={
            <Link href="/admin/chatbot/training/new" className={buttonVariants.secondary}>
              Create First Entry
            </Link>
          }
        />
      ) : (
        <div className={tableFrameClass}>
          <table className={tableClass}>
            <thead className="border-b border-border">
              <tr>
                <th scope="col" className={thClass}>
                  Question
                </th>
                <th scope="col" className={`${thClass} hidden s640:table-cell`}>
                  Category
                </th>
                <th scope="col" className={`${thClass} hidden s640:table-cell`}>
                  Priority
                </th>
                <th scope="col" className={thClass}>
                  Active
                </th>
                <th scope="col" className={thClass}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {entries.map((entry) => (
                <tr key={entry.id} className="hover:bg-muted/40">
                  <td className={`${tdClass} max-w-md truncate`}>{entry.question}<span className="mt-0.5 block text-xs text-muted-foreground s640:hidden">{entry.category} · priority {entry.priority}</span></td>
                  <td className={`${tdClass} hidden s640:table-cell`}>{entry.category}</td>
                  <td className={`${tdClass} tabular-nums hidden s640:table-cell`}>{entry.priority}</td>
                  <td className={tdClass}>
                    <span className={badgeClass}>{entry.isActive ? "Yes" : "No"}</span>
                  </td>
                  <td className={`${tdClass} text-right`}>
                    <Link href={`/admin/chatbot/training/${entry.id}`} className={linkClass}>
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

export default function TrainingPage() {
  return (
    <Suspense fallback={<PanelLoading variant="table" />}>
      <FreshState>
        <TrainingPageContent />
      </FreshState>
    </Suspense>
  );
}
