import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import SectionEditor from "@/components/admin/cms/SectionEditor";
import PageHeader from "@/components/admin/ui/PageHeader";
import { badgeClass, badgeSuccessClass, badgeWarningClass, linkClass } from "@/components/admin/ui/styles";
import { CMS_PAGE_INFO } from "@/lib/admin/cms-pages";
import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { isCmsPage, sectionsOf } from "@/lib/cms/registry";
import { loadEditorSection } from "@/lib/cms/service";
import FreshState from "@/components/admin/ui/FreshState";
import ContentPageSkeleton from "./skeleton";

export async function generateMetadata({ params }: { params: Promise<{ page: string }> }): Promise<Metadata> {
  const { page } = await params;
  return { title: isCmsPage(page) ? `${CMS_PAGE_INFO[page].label} content` : "Content" };
}

async function ContentPageEditorContent({ params }: { params: Promise<{ page: string }> }) {
  const actor = await requirePermission("editPages");
  const { page } = await params;
  if (!isCmsPage(page)) notFound();

  const info = CMS_PAGE_INFO[page];
  const definitions = Object.values(sectionsOf(page));
  const editors = await Promise.all(definitions.map((definition) => loadEditorSection(definition)));

  return (
    <div className="space-y-8">
      <PageHeader
        title={page === "site" ? "Site-wide details" : `${info.label} page`}
        back={{ href: "/admin/content", label: "Content" }}
        description={
          <>
            Open a section to change its wording. Visitors see a section only after it is published.{" "}
            {page === "site" ? "Your drafts also show in the previews of the other pages, except the menus and search titles. See the site:" : "Public page:"}{" "}
            <a href={info.path} target="_blank" rel="noreferrer" className={linkClass}>
              {info.path}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </>
        }
      />

      <div className="space-y-3">
        {definitions.map((definition, index) => {
          const editor = editors[index];
          const draft = editor.source === "draft";
          const status = draft ? (editor.publishedVersion ? "Unpublished changes" : "Draft") : editor.publishedVersion ? "Published" : "Site default";
          const statusClass = draft ? badgeWarningClass : editor.publishedVersion ? badgeSuccessClass : badgeClass;
          return (
            <details
              key={definition.key}
              open={draft}
              className="group rounded-2xl border border-border bg-card text-card-foreground shadow-[var(--admin-lift)]"
            >
              <summary className="admin-disclosure flex cursor-pointer items-center gap-3 rounded-2xl p-6 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <span className="min-w-0 flex-1">
                  <h2 className="text-base font-semibold">{definition.label}</h2>
                  {definition.description ? (
                    <span className="mt-0.5 block text-sm font-normal text-muted-foreground">{definition.description}</span>
                  ) : null}
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  <span className={statusClass}>{status}</span>
                  {editor.publishedVersion ? (
                    <span className="text-xs text-muted-foreground tabular-nums">Live v{editor.publishedVersion}</span>
                  ) : null}
                </span>
              </summary>
              <div className="border-t border-border p-6">
                <SectionEditor
                  page={page}
                  section={definition.key}
                  label={definition.label}
                  fields={definition.fields}
                  initial={editor.initial}
                  base={editor.base}
                  source={editor.source}
                  publishedVersion={editor.publishedVersion}
                  history={editor.history}
                  ignoredReason={editor.ignoredReason}
                  canEdit={hasPermission(actor, definition.editPermission)}
                  canPublish={hasPermission(actor, definition.editPermission) && hasPermission(actor, definition.publishPermission)}
                  previewHref={page === "site" ? undefined : `/preview/${page}`}
                />
              </div>
            </details>
          );
        })}
      </div>
    </div>
  );
}

export default function ContentPageEditor(props: Parameters<typeof ContentPageEditorContent>[0]) {
  return (
    <Suspense fallback={<ContentPageSkeleton />}>
      <FreshState>
        <ContentPageEditorContent {...props} />
      </FreshState>
    </Suspense>
  );
}
