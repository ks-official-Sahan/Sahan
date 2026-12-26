import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { TrainingControl } from "@/components/admin/chatbot/TrainingControl";
import VoyagePreparation from "@/components/admin/chatbot/VoyagePreparation";
import ActionForm, { SubmitButton } from "@/components/admin/ui/ActionForm";
import EmptyState from "@/components/admin/ui/EmptyState";
import FreshState from "@/components/admin/ui/FreshState";
import PageHeader from "@/components/admin/ui/PageHeader";
import { badgeClass, badgeWarningClass, buttonVariants, fieldClass, linkClass, listFrameClass } from "@/components/admin/ui/styles";
import { refreshKnowledgeAction } from "@/lib/actions/training-sources";
import { formatDateTime } from "@/lib/admin/format";
import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { KNOWLEDGE_PAGE_SIZE, KNOWLEDGE_PATH, knowledgeFilter, knowledgeHref, originalOf, parseKnowledgeListParams } from "@/lib/chatbot/knowledge/list-params";
import { SERVICE_SUMMARY } from "@/lib/chatbot/knowledge/sync";
import { isChoosableKind, KIND_LABEL } from "@/lib/chatbot/knowledge/tags";
import { repos } from "@/lib/data";
import { KNOWLEDGE_KINDS, type KnowledgePartRow } from "@/lib/data/knowledge";
import { cn } from "@/lib/utils";

import KnowledgeSkeleton from "./skeleton";

export const metadata: Metadata = { title: "Chatbot Knowledge", robots: "noindex, nofollow, nocache" };

// "Refresh now" reads GitHub and npm and prepares parts for Voyage inside this route's limit.
export const maxDuration = 60;

const PREVIEW_LENGTH = 240;

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** The group of each service and skill, for the link to its edit page. One read for each of the two kinds the page shows. */
async function groupsOf(rows: readonly KnowledgePartRow[]): Promise<Map<string, string>> {
  const has = (kind: string) => rows.some((row) => row.kind === kind);
  const [services, skills] = await Promise.all([
    has("service") ? repos.serviceGroups.listForAdmin() : [],
    has("skill") ? repos.skillGroups.listForAdmin() : [],
  ]);
  return new Map([
    ...services.flatMap((group) => group.services.map((service) => [service.id, group.id] as const)),
    ...skills.flatMap((group) => group.skills.map((skill) => [skill.id, group.id] as const)),
  ]);
}

async function KnowledgePageContent({ searchParams }: PageProps) {
  const user = await requirePermission("manageChatbotTraining");
  const params = parseKnowledgeListParams(await searchParams);
  const { rows, total } = await repos.knowledge.list(knowledgeFilter(params));
  const groupOf = await groupsOf(rows);
  const filtered = Boolean(params.kind || params.state || params.q);
  const pages = Math.max(1, Math.ceil(total / KNOWLEDGE_PAGE_SIZE));
  const first = (params.page - 1) * KNOWLEDGE_PAGE_SIZE + 1;

  return (
    <div className="space-y-8">
      <PageHeader
        title="Knowledge"
        description="Everything the chatbot can use to answer a visitor. Edits to an original carry over; add an item from its own list, such as Works or posts."
        actions={
          <ActionForm action={refreshKnowledgeAction} showMessage={false}>
            <SubmitButton variant="secondary" pendingLabel="Refreshing…">
              Refresh now
            </SubmitButton>
          </ActionForm>
        }
      />

      <VoyagePreparation />

      <form key={knowledgeHref(params)} method="get" className="grid grid-cols-2 items-end gap-4 s768:grid-cols-[minmax(0,1fr)_12rem_10rem_auto]" aria-label="Filter the Knowledge">
        <label className="col-span-2 space-y-1.5 text-sm s768:col-span-1">
          <span className="block font-medium">Search</span>
          <input type="search" enterKeyHint="search" name="q" defaultValue={params.q} maxLength={200} className={fieldClass} />
        </label>
        <label className="min-w-0 space-y-1.5 text-sm">
          <span className="block font-medium">Kind</span>
          <select name="kind" defaultValue={params.kind ?? ""} className={fieldClass}>
            <option value="">Any</option>
            {KNOWLEDGE_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {KIND_LABEL[kind]}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-0 space-y-1.5 text-sm">
          <span className="block font-medium">State</span>
          <select name="state" defaultValue={params.state ?? ""} className={fieldClass}>
            <option value="">Any</option>
            <option value="usable">In use</option>
            <option value="blocked">Blocked</option>
          </select>
        </label>
        <div className="col-span-2 flex gap-2 s768:col-span-1">
          <button type="submit" className={cn(buttonVariants.small, "h-11")}>
            Filter
          </button>
          {filtered ? (
            <Link href={KNOWLEDGE_PATH} className={cn(buttonVariants.small, "h-11")}>
              Clear
            </Link>
          ) : null}
        </div>
      </form>

      {rows.length === 0 ? (
        <EmptyState
          title={filtered || total > 0 ? "Nothing here" : "The Knowledge is empty"}
          description={total > 0 ? "This page is past the end of the list." : filtered ? "Nothing matches these filters." : "It fills by itself on the next daily check, or now with Refresh now."}
          action={
            total > 0 ? (
              <Link href={knowledgeHref({ ...params, page: 1 })} className={buttonVariants.secondary}>
                First page
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-3">
          <p className="text-sm tabular-nums text-muted-foreground">
            Showing {first} to {first + rows.length - 1} of {total} parts
          </p>
          <ul className={`${listFrameClass} divide-y divide-border`}>
            {rows.map((row) => {
              const original = originalOf(row, groupOf);
              return (
                <li key={row.id} className="space-y-2 px-4 py-4 s640:px-6 s640:py-5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="min-w-0 break-words text-[0.9375rem] font-semibold">
                      {row.title}
                      {row.part > 0 ? <span className="font-normal text-muted-foreground"> (part {row.part + 1})</span> : null}
                    </h2>
                    <span className={badgeClass}>{KIND_LABEL[row.kind]}</span>
                    {row.core ? <span className={badgeClass}>Sent with every question</span> : null}
                    {row.blockedReason !== null ? <span className={badgeWarningClass}>Blocked</span> : null}
                  </div>

                  {row.blockedReason !== null ? (
                    <p className="text-sm">Not used in answers. {row.blockedReason}</p>
                  ) : row.text.length <= PREVIEW_LENGTH ? (
                    <p className="max-w-[75ch] whitespace-pre-line break-words text-sm text-foreground/90">{row.text}</p>
                  ) : (
                    <details className="max-w-[75ch] text-sm text-foreground/90">
                      <summary className="cursor-pointer list-none break-words rounded-sm [&::-webkit-details-marker]:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        {row.text.slice(0, PREVIEW_LENGTH).trimEnd()}… <span className={linkClass}>Full text</span>
                      </summary>
                      <p className="mt-3 whitespace-pre-line break-words rounded-lg bg-muted/50 p-4">{row.text}</p>
                    </details>
                  )}

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                    {original && hasPermission(user, original.permission) ? (
                      <Link href={original.href} className={`${linkClass} py-1`}>
                        Open original<span className="sr-only">: {row.title}</span>
                      </Link>
                    ) : null}
                    {row.url ? (
                      <a href={row.url} className="min-h-6 break-all rounded-sm py-0.5 text-xs text-muted-foreground underline decoration-foreground/25 underline-offset-4 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        {row.url}
                      </a>
                    ) : null}
                    <span className="text-xs text-muted-foreground">Updated {formatDateTime(row.updatedAt)}</span>
                    {isChoosableKind(row.kind) && !(row.kind === "service" && row.refId === SERVICE_SUMMARY) ? (
                      <TrainingControl kind={row.kind} refId={row.refId} name={row.title} status={row.blockedReason === null ? "used" : "blocked"} canManage canAdd={false} showTag={false} className="s640:ml-auto" />
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {pages > 1 && rows.length > 0 ? (
        <nav aria-label="Pages" className="flex items-center gap-3 text-sm">
          {params.page > 1 ? (
            <Link href={knowledgeHref({ ...params, page: params.page - 1 })} className={buttonVariants.small}>
              Previous
            </Link>
          ) : null}
          <span className="tabular-nums text-muted-foreground">
            Page {params.page} of {pages}
          </span>
          {params.page < pages ? (
            <Link href={knowledgeHref({ ...params, page: params.page + 1 })} className={buttonVariants.small}>
              Next
            </Link>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}

export default function KnowledgePage(props: PageProps) {
  return (
    <Suspense fallback={<KnowledgeSkeleton />}>
      <FreshState>
        <KnowledgePageContent {...props} />
      </FreshState>
    </Suspense>
  );
}
