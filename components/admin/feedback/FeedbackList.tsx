"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import ActionForm, { ConfirmSubmitButton, SubmitButton } from "@/components/admin/ui/ActionForm";
import { TrainingBulkActions, TrainingControl, TrainingFilterSelect } from "@/components/admin/chatbot/TrainingControl";
import EmptyState from "@/components/admin/ui/EmptyState";
import { badgeClass, badgeSuccessClass, badgeWarningClass, buttonVariants, fieldClass, linkClass, tableCheckClass } from "@/components/admin/ui/styles";
import { deleteFeedbackAction, setFeedbackStatusAction } from "@/lib/actions/feedback";
import type { ActionState } from "@/lib/actions/state";
import { formatDateTime } from "@/lib/admin/format";
import type { TrainingFilter, TrainingStatuses } from "@/lib/chatbot/knowledge/tags";
import type { FeedbackRow, FeedbackSort, FeedbackStatus } from "@/lib/data/feedback";
import { cn } from "@/lib/utils";
import { FEEDBACK_SORT_LABEL, FEEDBACK_TAB_LABEL, FEEDBACK_TABS, type FeedbackTab } from "./params";
import FeedbackAvatar from "./FeedbackAvatar";

const SEARCH_DEBOUNCE_MS = 300;
const EXCERPT_LENGTH = 140;
const EMPTY_SELECTION: ReadonlySet<string> = new Set();
const STATUS_BADGE: Record<FeedbackStatus, string> = { PENDING: badgeWarningClass, APPROVED: badgeSuccessClass, REJECTED: badgeClass };
const STATUS_LABEL: Record<FeedbackStatus, string> = { PENDING: "Pending", APPROVED: "Approved", REJECTED: "Rejected" };
const EMPTY_TEXT: Record<FeedbackTab, string> = {
  PENDING: "No feedback waiting for review.",
  APPROVED: "No approved feedback yet.",
  REJECTED: "No rejected feedback.",
  all: "No feedback matches these filters.",
};

interface FeedbackListProps {
  rows: FeedbackRow[];
  total: number;
  page: number;
  pageSize: number;
  tab: FeedbackTab;
  q: string;
  sort: FeedbackSort;
  service: string;
  featured: boolean;
  counts: Record<FeedbackTab, number>;
  services: Array<{ id: string; name: string }>;
  canModerate: boolean;
  training: TrainingStatuses;
  trainingFilter: TrainingFilter | undefined;
  canTrain: boolean;
}

const excerpt = (text: string) => (text.length > EXCERPT_LENGTH ? `${text.slice(0, EXCERPT_LENGTH).trimEnd()}…` : text);

export default function FeedbackList({ rows, total, page, pageSize, tab, q, sort, service, featured, counts, services, canModerate, training, trainingFilter, canTrain }: FeedbackListProps) {
  const canSelect = canModerate || canTrain;
  const router = useRouter();
  const searchParams = useSearchParams();
  const searchTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(searchTimer.current), []);

  // Selection belongs to the view it was made in: a new filter or page clears it.
  const urlKey = searchParams.toString();
  const [selection, setSelection] = useState<{ key: string; ids: Set<string> }>({ key: urlKey, ids: new Set() });
  const selected = selection.key === urlKey ? selection.ids : EMPTY_SELECTION;
  const setSelected = (ids: Set<string>) => setSelection({ key: urlKey, ids });

  const navigate = (changes: Record<string, string | undefined>, mode: "push" | "replace" = "push") => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    if (!("page" in changes)) next.delete("page");
    const query = next.toString();
    const href = query ? `/admin/feedback?${query}` : "/admin/feedback";
    if (mode === "replace") router.replace(href);
    else router.push(href);
  };

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };
  const toggleAll = () => setSelected(selected.size === rows.length ? new Set() : new Set(rows.map((row) => row.id)));

  const idsJson = JSON.stringify([...selected]);
  const count = selected.size;
  const afterBulk = (state: ActionState) => {
    if (state.ok) setSelected(new Set());
  };

  const firstRow = rows.length === 0 ? 0 : (page - 1) * pageSize + 1;
  const lastRow = Math.min(page * pageSize, total);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const allSelected = rows.length > 0 && selected.size === rows.length;

  return (
    <section aria-labelledby="feedback-list-heading" className="space-y-4">
      <h2 id="feedback-list-heading" className="sr-only">
        Feedback
      </h2>

      {/* Status tabs: each shows its count, Pending first because it needs action. */}
      <div role="group" aria-label="Filter by status" className="no-scrollbar flex max-w-full gap-1 overflow-x-auto overscroll-x-contain rounded-full border border-border bg-card p-1">
        {FEEDBACK_TABS.map((value) => {
          const current = tab === value;
          return (
            <button
              key={value}
              type="button"
              aria-pressed={current}
              onClick={() => navigate({ tab: value === "PENDING" ? undefined : value })}
              className={cn(
                "flex h-9 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(pointer:coarse)]:h-11",
                current ? "bg-muted text-foreground ring-1 ring-inset ring-foreground/25" : "text-muted-foreground hover:bg-muted hover:text-foreground"
              )}
            >
              {FEEDBACK_TAB_LABEL[value]}
              <span className="rounded-full bg-background px-1.5 text-xs tabular-nums">{counts[value]}</span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <input
          type="search" enterKeyHint="search"
          aria-label="Search feedback"
          placeholder="Name, email, role or message"
          defaultValue={q}
          // Filters as you type (300ms after the last key); Enter still works at once.
          onChange={(event) => {
            const value = event.target.value.trim();
            window.clearTimeout(searchTimer.current);
            searchTimer.current = window.setTimeout(() => navigate({ q: value }, "replace"), SEARCH_DEBOUNCE_MS);
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            window.clearTimeout(searchTimer.current);
            navigate({ q: (event.target as HTMLInputElement).value.trim() }, "replace");
          }}
          className={cn(fieldClass, "min-w-[12rem] flex-1 sm:max-w-sm")}
        />
        <label className="sr-only" htmlFor="feedback-sort">
          Sort
        </label>
        <select id="feedback-sort" value={sort} onChange={(event) => navigate({ sort: event.target.value })} className={cn(fieldClass, "w-auto min-w-44")}>
          {(Object.keys(FEEDBACK_SORT_LABEL) as FeedbackSort[]).map((value) => (
            <option key={value} value={value}>
              {FEEDBACK_SORT_LABEL[value]}
            </option>
          ))}
        </select>
        <label className="sr-only" htmlFor="feedback-service">
          Service
        </label>
        <select id="feedback-service" value={service} onChange={(event) => navigate({ service: event.target.value || undefined })} className={cn(fieldClass, "w-auto min-w-44")}>
          <option value="">All services</option>
          {services.map((group) => (
            <option key={group.id} value={group.id}>
              {group.name}
            </option>
          ))}
        </select>
        <label className="inline-flex h-11 items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            checked={featured}
            onChange={(event) => navigate({ featured: event.target.checked ? "1" : undefined })}
            className={tableCheckClass}
          />
          Featured only
        </label>
        <TrainingFilterSelect value={trainingFilter} />
      </div>

      {canSelect && count > 0 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-muted/40 p-3" role="group" aria-label="Bulk actions">
          <span className="text-sm text-muted-foreground" aria-live="polite">
            {count} selected
          </span>
          {canTrain ? <TrainingBulkActions kind="feedback" idsJson={idsJson} onResult={afterBulk} /> : null}
          {canModerate ? (
          <>
          <ActionForm action={setFeedbackStatusAction} onResult={afterBulk} className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="ids" value={idsJson} />
            <SubmitButton name="status" value="APPROVED" variant="small" pendingLabel="Working…">
              Approve
            </SubmitButton>
            <SubmitButton name="status" value="REJECTED" variant="small" pendingLabel="Working…">
              Reject
            </SubmitButton>
          </ActionForm>
          <ActionForm action={deleteFeedbackAction} onResult={afterBulk} className="flex items-center gap-2">
            <input type="hidden" name="ids" value={idsJson} />
            <ConfirmSubmitButton
              variant="smallDanger"
              pendingLabel="Deleting…"
              confirmMessage={`Move ${count} feedback ${count === 1 ? "entry" : "entries"} to Trash?`}
            >
              Delete
            </ConfirmSubmitButton>
          </ActionForm>
          </>
          ) : null}
        </div>
      ) : null}

      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-[var(--admin-lift)]">
        {rows.length === 0 ? (
          <EmptyState title={EMPTY_TEXT[tab]} description={q || service || featured || trainingFilter ? "Try clearing a filter." : undefined} />
        ) : (
          <>
            {canSelect ? (
              <div className="flex items-center gap-3 border-b border-border bg-muted/40 px-4 py-2.5">
                <input
                  type="checkbox"
                  aria-label="Select all on this page"
                  checked={allSelected}
                  onChange={toggleAll}
                  className={tableCheckClass}
                />
                <span className="text-xs font-semibold text-muted-foreground">Select all on this page</span>
              </div>
            ) : null}
            <ul className="divide-y divide-border">
              {rows.map((row) => {
                const label = `${row.name}${row.serviceName ? `, ${row.serviceName}` : ""}`;
                return (
                  <li key={row.id} className="flex gap-3 px-4 py-4 transition-colors duration-100 hover:bg-muted/60">
                    {canSelect ? (
                      <input
                        type="checkbox"
                        aria-label={`Select feedback from ${row.name}`}
                        checked={selected.has(row.id)}
                        onChange={() => toggle(row.id)}
                        className={cn(tableCheckClass, "mt-2.5")}
                      />
                    ) : null}
                    <FeedbackAvatar name={row.name} url={row.avatarUrl} className="size-10" />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <Link href={`/admin/feedback/${row.id}`} className={cn(linkClass, "truncate")} aria-label={`Open feedback from ${label}`}>
                          {row.name}
                        </Link>
                        {row.roleLine ? <span className="truncate text-sm text-muted-foreground">{row.roleLine}</span> : null}
                      </div>
                      <p className="text-sm text-foreground/90">{excerpt(row.message)}</p>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <span className={STATUS_BADGE[row.status]}>{STATUS_LABEL[row.status]}</span>
                        {row.invited ? <span className={badgeClass}>Invited</span> : null}
                        {row.featured ? <span className={badgeSuccessClass}>Featured</span> : null}
                        {row.rating !== null ? (
                          <span role="img" aria-label={`Rated ${row.rating} of 5`} className="tabular-nums">
                            ★ {row.rating}/5
                          </span>
                        ) : null}
                        {row.serviceName ? <span>{row.serviceName}</span> : null}
                        <time dateTime={row.createdAt.toISOString()}>{formatDateTime(row.createdAt)}</time>
                      </div>
                      <TrainingControl kind="feedback" refId={row.id} name={row.name} status={training[row.id]} canManage={canTrain} canAdd={row.status === "APPROVED"} />
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm text-muted-foreground">{total === 0 ? "Showing 0 of 0" : `Showing ${firstRow}–${lastRow} of ${total}`}</div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => navigate({ page: String(Math.max(1, page - 1)) })} disabled={page <= 1} className={buttonVariants.small}>
            Previous
          </button>
          <span className="whitespace-nowrap px-1 text-sm tabular-nums">
            {page} of {totalPages}
          </span>
          <button
            type="button"
            onClick={() => navigate({ page: String(Math.min(totalPages, page + 1)) })}
            disabled={page >= totalPages}
            className={buttonVariants.small}
          >
            Next
          </button>
        </div>
      </div>
    </section>
  );
}
