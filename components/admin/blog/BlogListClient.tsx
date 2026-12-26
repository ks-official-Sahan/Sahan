"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import ActionForm, { ConfirmSubmitButton, SubmitButton } from "@/components/admin/ui/ActionForm";
import EmptyState from "@/components/admin/ui/EmptyState";
import { badgeClass, badgeSuccessClass, badgeWarningClass, buttonVariants, fieldClass, linkClass, tableCheckClass, tableClass, tableFrameClass, tdClass, thClass } from "@/components/admin/ui/styles";
import { TrainingBulkActions, TrainingControl, TrainingFilterSelect } from "@/components/admin/chatbot/TrainingControl";
import type { ActionState } from "@/lib/actions/state";
import { bulkArchivePostsAction, bulkDeletePostsAction, bulkPostStatusAction } from "@/lib/actions/blog";
import { formatDateTime } from "@/lib/admin/format";
import { useAdminBlogPosts, useInvalidateAdminBlogPosts } from "@/lib/admin/hooks/use-blog-posts";
import {
  ADMIN_POST_STATUS_FILTERS,
  ADMIN_POSTS_PAGE_SIZE,
  adminPostListSearch,
  parseAdminPostListParams,
  type AdminPostListParams,
  type AdminPostRow,
  type AdminPostStatusFilter,
} from "@/lib/blog/admin-list-params";
import { cn } from "@/lib/utils";

export type BlogListRow = AdminPostRow;

const STATUS_LABEL: Record<AdminPostStatusFilter, string> = {
  all: "All statuses",
  DRAFT: "Draft",
  SCHEDULED: "Scheduled",
  PUBLISHED: "Published",
  ARCHIVED: "Archived",
};

// Published is the "fine" state (mint), scheduled needs a look (amber), the rest is neutral ink.
const STATUS_BADGE: Record<string, string> = {
  PUBLISHED: badgeSuccessClass,
  SCHEDULED: badgeWarningClass,
};

const SEARCH_DEBOUNCE_MS = 300;
const EMPTY_SELECTION: ReadonlySet<string> = new Set();

// The URL (?page, ?q, ?status) is the list's only state, so a filtered view
// can be bookmarked and Back works. Changes go through history.pushState /
// replaceState, which Next's router syncs into useSearchParams without a
// server round trip; React Query then fetches just the list JSON.
function navigate(params: AdminPostListParams, mode: "push" | "replace") {
  const search = adminPostListSearch(params);
  const url = search ? `?${search}` : window.location.pathname;
  if (mode === "push") window.history.pushState(null, "", url);
  else window.history.replaceState(null, "", url);
}

export default function BlogListClient({ canPublish, canDelete, canTrain }: { canPublish: boolean; canDelete: boolean; canTrain: boolean }) {
  const canSelect = canPublish || canDelete || canTrain;
  const searchParams = useSearchParams();
  const params = useMemo(() => parseAdminPostListParams(searchParams), [searchParams]);

  const { data, isFetching, isError, error } = useAdminBlogPosts(params);
  const invalidate = useInvalidateAdminBlogPosts();
  const posts = useMemo(() => data?.posts ?? [], [data]);
  const total = data?.total ?? 0;
  const totalPages = data?.totalPages ?? 1;

  // Both are keyed to the URL they were made against, so Back/Forward or a new
  // filter resets them during render instead of through an effect.
  const urlKey = adminPostListSearch(params);
  const [search, setSearch] = useState({ q: params.q, value: params.q });
  const searchInput = search.q === params.q ? search.value : params.q;
  const [selection, setSelection] = useState({ key: urlKey, ids: new Set<string>() });
  const selected = selection.key === urlKey ? selection.ids : EMPTY_SELECTION;

  // Typing replaces the history entry (no Back step per keystroke) once it pauses.
  useEffect(() => {
    const q = searchInput.trim();
    if (q === params.q) return;
    const timer = setTimeout(() => navigate({ ...params, q, page: 1 }, "replace"), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchInput, params]);

  const setSelected = (ids: Set<string>) => setSelection({ key: urlKey, ids });

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };

  const toggleAll = () => setSelected(selected.size === posts.length ? new Set() : new Set(posts.map((post) => post.id)));

  const idsJson = JSON.stringify([...selected]);
  const afterBulkAction = (state: ActionState) => {
    if (!state.ok) return;
    setSelected(new Set());
    void invalidate();
  };

  const firstRow = posts.length === 0 ? 0 : (params.page - 1) * ADMIN_POSTS_PAGE_SIZE + 1;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="search" enterKeyHint="search"
          value={searchInput}
          onChange={(event) => setSearch({ q: params.q, value: event.target.value })}
          placeholder="Search title"
          aria-label="Search posts by title"
          className={cn(fieldClass, "max-w-xs")}
        />
        <select
          value={params.status}
          onChange={(event) => navigate({ ...params, status: event.target.value as AdminPostStatusFilter, page: 1 }, "push")}
          aria-label="Filter by status"
          className={cn(fieldClass, "w-auto min-w-40")}
        >
          {ADMIN_POST_STATUS_FILTERS.map((value) => (
            <option key={value} value={value}>
              {STATUS_LABEL[value]}
            </option>
          ))}
        </select>
        <TrainingFilterSelect value={params.training} onChange={(training) => navigate({ ...params, training, page: 1 }, "push")} />
        <select
          value={params.from}
          onChange={(event) => navigate({ ...params, from: event.target.value === "queue" ? "queue" : "all", page: 1 }, "push")}
          aria-label="Filter by origin"
          className={cn(fieldClass, "w-auto min-w-40")}
        >
          <option value="all">All origins</option>
          <option value="queue">From the Topic queue</option>
        </select>
        <span aria-live="polite" className="text-xs text-muted-foreground">
          {isFetching ? "Updating…" : ""}
        </span>
      </div>

      {isError ? (
        <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm">
          {error instanceof Error ? error.message : "Could not load posts."}
        </p>
      ) : null}

      {selected.size > 0 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-muted/40 p-3">
          <span className="text-sm text-muted-foreground">{selected.size} selected</span>
          {canTrain ? <TrainingBulkActions kind="post" idsJson={idsJson} onResult={afterBulkAction} /> : null}
          {canPublish ? (
            <ActionForm action={bulkPostStatusAction} onResult={afterBulkAction} className="flex flex-wrap items-center gap-2">
              <input type="hidden" name="ids" value={idsJson} />
              <SubmitButton name="action" value="publish" variant="small" pendingLabel="Working…">
                Publish
              </SubmitButton>
              <SubmitButton name="action" value="unpublish" variant="small" pendingLabel="Working…">
                Unpublish
              </SubmitButton>
            </ActionForm>
          ) : null}
          {canDelete ? (
            <ActionForm action={bulkArchivePostsAction} onResult={afterBulkAction} className="flex items-center gap-2">
              <input type="hidden" name="ids" value={idsJson} />
              <ConfirmSubmitButton
                variant="smallDanger"
                pendingLabel="Archiving…"
                confirmMessage={`Archive ${selected.size} post${selected.size === 1 ? "" : "s"}?`}
              >
                Archive
              </ConfirmSubmitButton>
            </ActionForm>
          ) : null}
          {canDelete ? (
            <ActionForm action={bulkDeletePostsAction} onResult={afterBulkAction} className="flex items-center gap-2">
              <input type="hidden" name="ids" value={idsJson} />
              <ConfirmSubmitButton
                variant="smallDanger"
                pendingLabel="Deleting…"
                confirmMessage={`Delete ${selected.size} post${selected.size === 1 ? "" : "s"}? This cannot be undone.`}
              >
                Delete
              </ConfirmSubmitButton>
            </ActionForm>
          ) : null}
        </div>
      ) : null}

      {/* relative: the sr-only header is absolute; without it the scroller cannot clip it and the page widens. */}
      {posts.length === 0 && !isFetching ? (
        <EmptyState title="No posts match" description="Try another search or filter." />
      ) : (
      <div className={tableFrameClass} aria-busy={isFetching}>
        <table className={cn(tableClass, "min-w-0 s640:min-w-[40rem]", isFetching && "opacity-70 transition-opacity")}>
          <thead>
            <tr className="border-b border-border">
              {canSelect ? (
                <th scope="col" className={cn(thClass, "w-10")}>
                  <input
                    type="checkbox"
                    aria-label="Select all posts on this page"
                    checked={posts.length > 0 && selected.size === posts.length}
                    onChange={toggleAll}
                    className={tableCheckClass}
                  />
                </th>
              ) : null}
              <th className={thClass}>Title</th>
              <th className={`${thClass} hidden s640:table-cell`}>Topic</th>
              <th className={thClass}>Status</th>
              <th className={`${thClass} hidden s640:table-cell`}>Updated</th>
            </tr>
          </thead>
          <tbody>
            {posts.map((post) => (
              <tr key={post.id} className="border-b border-border/60">
                {canSelect ? (
                  <td className={tdClass}>
                    <input
                      type="checkbox"
                      aria-label={`Select ${post.title}`}
                      checked={selected.has(post.id)}
                      onChange={() => toggle(post.id)}
                      className={cn(tableCheckClass, "mt-0.5")}
                    />
                  </td>
                ) : null}
                <td className={tdClass}>
                  <Link href={`/admin/blog/${post.id}`} className={linkClass}>
                    {post.title}
                  </Link>
                  <div className="text-xs text-muted-foreground">/updates/{post.slug}</div>
                  <span className="mt-0.5 block text-xs text-muted-foreground s640:hidden">{post.topic} · {formatDateTime(post.updatedAt)}</span>
                  <TrainingControl
                    kind="post"
                    refId={post.id}
                    name={post.title}
                    status={post.training}
                    canManage={canTrain}
                    canAdd={post.status === "PUBLISHED"}
                    onDone={() => void invalidate()}
                    className="mt-2"
                  />
                </td>
                <td className={cn(tdClass, "hidden s640:table-cell")}>{post.topic}</td>
                <td className={tdClass}>
                  <span className={STATUS_BADGE[post.status] ?? badgeClass}>{STATUS_LABEL[post.status]}</span>
                  {post.fromQueue ? <span className={cn(badgeClass, "ml-1.5")}>From queue</span> : null}
                </td>
                <td className={cn(tdClass, "text-sm text-muted-foreground tabular-nums hidden s640:table-cell")}>{formatDateTime(post.updatedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}

      {totalPages > 1 ? (
        <nav aria-label="Pagination" className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
          <span>
            Showing {firstRow} to {Math.min(params.page * ADMIN_POSTS_PAGE_SIZE, total)} of {total}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => navigate({ ...params, page: Math.max(1, params.page - 1) }, "push")}
              disabled={params.page <= 1}
              className={buttonVariants.small}
            >
              Previous
            </button>
            <span>
              Page {params.page} of {totalPages}
            </span>
            <button
              type="button"
              onClick={() => navigate({ ...params, page: Math.min(totalPages, params.page + 1) }, "push")}
              disabled={params.page >= totalPages}
              className={buttonVariants.small}
            >
              Next
            </button>
          </div>
        </nav>
      ) : null}
    </div>
  );
}
