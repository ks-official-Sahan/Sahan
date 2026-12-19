import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import PageHeader from "@/components/admin/ui/PageHeader";
import { badgeWarningClass, cardClass } from "@/components/admin/ui/styles";
import { CMS_PAGE_INFO } from "@/lib/admin/cms-pages";
import { requirePermission } from "@/lib/auth/dal";
import { CMS_PAGES } from "@/lib/cms/registry";
import { loadPageSummary } from "@/lib/cms/service";
import FreshState from "@/components/admin/ui/FreshState";
import PanelLoading from "@/app/admin/(panel)/loading";

export const metadata: Metadata = { title: "Content" };

async function ContentPageContent() {
  await requirePermission("editPages");
  const summaries = await Promise.all(CMS_PAGES.map((page) => loadPageSummary(page)));

  return (
    <div className="space-y-8">
      <PageHeader
        title="Content"
        description="Edit the words on each public page. Changes stay drafts until they are published, and every change is written to the audit log."
      />

      <ul className="grid gap-4 s640:grid-cols-2">
        {CMS_PAGES.map((page, index) => {
          const info = CMS_PAGE_INFO[page];
          const sections = summaries[index];
          const drafts = sections.filter((section) => section.hasDraft).length;
          const live = sections.filter((section) => section.publishedVersion !== null).length;
          return (
            <li key={page}>
              <Link
                href={`/admin/content/${page}`}
                className={`${cardClass} block h-full transition-colors hover:border-foreground/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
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
                  {sections.length} sections, {live} edited and published
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export default function ContentPage() {
  return (
    <Suspense fallback={<PanelLoading variant="cards" />}>
      <FreshState>
        <ContentPageContent />
      </FreshState>
    </Suspense>
  );
}
