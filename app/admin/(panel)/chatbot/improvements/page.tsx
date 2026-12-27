import { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import EmptyState from "@/components/admin/ui/EmptyState";
import FreshState from "@/components/admin/ui/FreshState";
import LinkRow from "@/components/admin/ui/LinkRow";
import PageHeader from "@/components/admin/ui/PageHeader";
import { badgeClass, badgeWarningClass, buttonVariants, linkClass, tableClass, tableFrameClass, tdClass, thClass } from "@/components/admin/ui/styles";
import { countText, relativeTime } from "@/lib/admin/format";
import { requirePermission } from "@/lib/auth/dal";
import { repos } from "@/lib/data";
import TrainingSkeleton from "../training/skeleton";

export const metadata: Metadata = {
  title: "Improvements",
  robots: "noindex, nofollow, nocache",
};

const ORIGINS: Record<string, string> = { person: "Written by hand", lead: "From a lead", questions: "From visitor questions" };

async function ImprovementsPageContent() {
  await requirePermission("manageChatbotTraining");

  // shortcut: shows the first 100, most asked first; add pages if a backlog ever grows past that.
  const drafts = await repos.draftAnswers.listWaiting({ limit: 100, offset: 0 });

  return (
    <div className="space-y-8">
      <PageHeader
        title="Improvements"
        description="Draft answers waiting for a decision. The chatbot uses one only after it is approved."
        actions={
          <Link href="/admin/chatbot/improvements/new" className={buttonVariants.primary}>
            New draft answer
          </Link>
        }
      />

      {drafts.length === 0 ? (
        <EmptyState title="Nothing is waiting" description="Write a draft answer here, or start one from a lead." />
      ) : (
        <div className={tableFrameClass}>
          <table className={tableClass}>
            <thead className="border-b border-border">
              <tr>
                <th scope="col" className={thClass}>
                  Question
                </th>
                <th scope="col" className={`${thClass} hidden s640:table-cell`}>
                  Origin
                </th>
                <th scope="col" className={`${thClass} hidden s640:table-cell`}>
                  Added
                </th>
                <th scope="col" className={thClass}>
                  Answer
                </th>
                <th scope="col" className={thClass}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {drafts.map((draft) => {
                const origin = `${ORIGINS[draft.origin] ?? draft.origin}${draft.askCount > 0 ? `, asked ${countText(draft.askCount, "time")}` : ""}`;
                return (
                  <LinkRow key={draft.id} href={`/admin/chatbot/improvements/${draft.id}`} className="hover:bg-muted/40">
                    <td className={`${tdClass} max-w-md`}>
                      <span className="line-clamp-2 break-words font-medium">{draft.question}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground s640:hidden">{origin}</span>
                    </td>
                    <td className={`${tdClass} hidden s640:table-cell`}>{origin}</td>
                    <td className={`${tdClass} hidden s640:table-cell`}>{relativeTime(draft.createdAt)}</td>
                    <td className={tdClass}>
                      <span className={draft.answer ? badgeClass : badgeWarningClass}>{draft.answer ? "Written" : "Missing"}</span>
                    </td>
                    <td className={`${tdClass} text-right`}>
                      <Link href={`/admin/chatbot/improvements/${draft.id}`} className={`${linkClass} inline-flex min-h-6 items-center`} aria-label={`Review: ${draft.question}`}>
                        Review
                      </Link>
                    </td>
                  </LinkRow>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function ImprovementsPage() {
  return (
    <Suspense fallback={<TrainingSkeleton />}>
      <FreshState>
        <ImprovementsPageContent />
      </FreshState>
    </Suspense>
  );
}
