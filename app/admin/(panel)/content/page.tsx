import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { TrainingControl, TrainingFilterSelect } from "@/components/admin/chatbot/TrainingControl";
import EmptyState from "@/components/admin/ui/EmptyState";
import PageHeader from "@/components/admin/ui/PageHeader";
import { badgeWarningClass, cardClass } from "@/components/admin/ui/styles";
import { CMS_PAGE_INFO } from "@/lib/admin/cms-pages";
import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { matchesTraining, parseTrainingFilter } from "@/lib/chatbot/knowledge/tags";
import { PAGES_WITHOUT_TEXT } from "@/lib/chatbot/knowledge/pages";
import { trainingFor } from "@/lib/chatbot/knowledge/training";
import { CMS_PAGES } from "@/lib/cms/registry";
import { loadPageSummary } from "@/lib/cms/service";
import FreshState from "@/components/admin/ui/FreshState";
import ContentSkeleton from "./skeleton";

export const metadata: Metadata = { title: "Content" };

interface PageProps {
  searchParams: Promise<{ training?: string | string[] }>;
}

async function ContentPageContent({ searchParams }: PageProps) {
  const canTrain = hasPermission(await requirePermission("editPages"), "manageChatbotTraining");
  const filter = parseTrainingFilter((await searchParams).training);
  const training = await trainingFor("page");
  const pages = CMS_PAGES.filter((page) => (!filter || !PAGES_WITHOUT_TEXT.has(page)) && matchesTraining(training, page, filter));
  const summaries = await Promise.all(pages.map((page) => loadPageSummary(page)));

  return (
    <div className="space-y-8">
      <PageHeader
        title="Content"
        description="Edit the words on each public page. Changes stay drafts until they are published, and every change is written to the audit log."
      />

      <TrainingFilterSelect value={filter} />

      {pages.length === 0 ? <EmptyState title="Nothing matches" description="Try another training filter." /> : null}
      <ul className="grid gap-4 s640:grid-cols-2">
        {pages.map((page, index) => {
          const info = CMS_PAGE_INFO[page];
          const sections = summaries[index];
          const drafts = sections.filter((section) => section.hasDraft).length;
          const live = sections.filter((section) => section.publishedVersion !== null).length;
          return (
            <li key={page} className="flex flex-col gap-2">
              <Link
                href={`/admin/content/${page}`}
                className={`${cardClass} block flex-1 transition-colors hover:border-foreground/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
              >
                <span className="flex items-start justify-between gap-3">
                  <span className="text-base font-medium">{info.label}</span>
                  {drafts > 0 ? (
                    <span className={badgeWarningClass}>
                      {drafts} {drafts === 1 ? "draft" : "drafts"}
                    </span>
                  ) : null}
                </span>
                <span className="mt-1 block text-sm text-muted-foreground">{info.blurb}</span>
                <span className="mt-3 block text-xs tabular-nums text-muted-foreground">
                  {sections.length} {sections.length === 1 ? "section" : "sections"}, {live} edited and published
                </span>
              </Link>
              {PAGES_WITHOUT_TEXT.has(page) ? null : (
                <TrainingControl kind="page" refId={page} name={info.label} status={training[page]} canManage={canTrain} canAdd />
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export default function ContentPage(props: PageProps) {
  return (
    <Suspense fallback={<ContentSkeleton />}>
      <FreshState>
        <ContentPageContent {...props} />
      </FreshState>
    </Suspense>
  );
}
