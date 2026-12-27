"use client";

import { isPrivateSourceKind, MAX_SOURCE_LENGTH, MAX_SOURCES, sourceKey, type PostSourceKind, type SourceOption, type SourcesPreview } from "@sahan-sac/blog-kit/sources";
import { useQuery } from "@tanstack/react-query";
import { useDeferredValue, useEffect, useId, useRef, useState } from "react";

import Icon from "@/components/icons/Icon";
import { fieldClass, linkClass, textareaClass } from "@/components/admin/ui/styles";
import { fetchAdminJson } from "@/lib/admin/hooks/fetch-json";
import { queryKeys } from "@/lib/cache/query-keys";
import { cn } from "@/lib/utils";

import { editsOf, filterOptions, hasPrivate, NO_SOURCES, refsOf, withPreview, type SourceSelection } from "./selection";

// Choosing Post sources and reading exactly what they send. The list is fetched
// once when opened and searched here. Every change asks the server for a new
// preview, and the parent may not send until it has arrived (previewPending).

const KIND_LABELS: Record<PostSourceKind, string> = {
  work: "Work",
  experience: "Experience",
  skill: "Skill",
  service: "Service",
  repository: "Repository",
  package: "Package",
  post: "Earlier post",
  feedback: "Feedback",
  privateRepository: "Private repository",
  unpublishedWork: "Unpublished work",
  unpublishedPost: "Unpublished post",
  lead: "Lead",
  adminNote: "Admin note",
};

/** Rows drawn at once; the search narrows the rest. */
const ROWS = 60;

export default function SourcePicker({
  value,
  onChange,
  disabled,
  includePrivate = false,
  previewSaved = false,
}: {
  value: SourceSelection;
  onChange: (update: (current: SourceSelection) => SourceSelection) => void;
  disabled?: boolean;
  /** Only where writing in steps: one-click refuses private sources. The server still offers them to a developer only. */
  includePrivate?: boolean;
  /** Saved sources arrive without a preview: ask for it when the picker mounts. Leave it out where the parent does that. */
  previewSaved?: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<PostSourceKind | "">("");
  const [error, setError] = useState<string | null>(null);
  /** Private texts being edited and not yet checked by the server, by sourceKey. */
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const requestRef = useRef<AbortController | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => () => requestRef.current?.abort(), []);

  const list = useQuery({
    queryKey: includePrivate ? queryKeys.admin.postSourcesWithPrivate : queryKeys.admin.postSources,
    queryFn: ({ signal }) => fetchAdminJson<{ options: SourceOption[]; unavailable: PostSourceKind[] }>(`/api/admin/ai/sources${includePrivate ? "?private=1" : ""}`, signal),
    enabled: open,
    staleTime: 60_000,
  });

  const options = list.data?.options ?? [];
  const matches = filterOptions(options, useDeferredValue(search), kind);
  const kinds = [...new Set(options.map((option) => option.kind))];
  const chosenKeys = new Set(value.chosen.map(sourceKey));
  const full = value.chosen.length >= MAX_SOURCES;

  async function choose(chosen: SourceOption[]) {
    const edits = { ...value.edits, ...drafts };
    requestRef.current?.abort();
    setError(null);
    setDrafts({});
    if (!chosen.length) {
      onChange(() => NO_SOURCES);
      return;
    }
    const next: SourceSelection = { chosen, preview: null, dropped: [], edits };
    onChange(() => next);

    const controller = new AbortController();
    requestRef.current = controller;
    try {
      const response = await fetch("/api/admin/ai/sources/preview", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sources: refsOf(next), edits: editsOf(next) }),
        signal: controller.signal,
      });
      const data = (await response.json().catch(() => null)) as (SourcesPreview & { error?: string }) | null;
      if (controller.signal.aborted) return;
      if (!response.ok || !data) setError(data?.error || "The preview could not be loaded.");
      else onChange((current) => withPreview(current, data));
    } catch {
      if (!controller.signal.aborted) setError("The preview could not be loaded.");
    }
  }

  useEffect(() => {
    if (!previewSaved || !value.chosen.length || value.preview) return;
    const timer = setTimeout(() => void choose(value.chosen), 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on mount only; later changes go through choose()
  }, []);

  const toggle = (option: SourceOption) =>
    void choose(chosenKeys.has(sourceKey(option)) ? value.chosen.filter((item) => sourceKey(item) !== sourceKey(option)) : [...value.chosen, option]);

  function remove(key: string) {
    // The button goes away with its item, so focus moves to the preview.
    previewRef.current?.focus();
    void choose(value.chosen.filter((item) => sourceKey(item) !== key));
  }

  const status = error
    ? null
    : value.chosen.length && !value.preview
      ? "Loading the preview…"
      : value.preview?.items.length
        ? `Preview ready: ${value.preview.items.length} ${value.preview.items.length === 1 ? "source" : "sources"}, ${value.preview.text.length.toLocaleString("en")} characters.`
        : null;

  return (
    <div className="mt-3 rounded-md border border-border">
      <details onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary className="cursor-pointer select-none rounded-md px-3 py-2 text-sm font-medium hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          Post sources{" "}
          <span className="font-normal text-muted-foreground">{value.chosen.length ? `(${value.chosen.length} of ${MAX_SOURCES} chosen)` : "(optional)"}</span>
        </summary>
        <fieldset disabled={disabled} className="min-w-0 space-y-3 px-3 pb-3 pt-1">
          <legend className="sr-only">Choose Post sources</legend>
          <div className="grid grid-cols-1 gap-3 s640:grid-cols-2">
            <div>
              <label htmlFor={`${id}-search`} className="text-xs font-medium text-muted-foreground">
                Search sources
              </label>
              <input
                id={`${id}-search`}
                type="search" enterKeyHint="search"
                className={cn(fieldClass, "mt-1")}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                // Enter would submit the post form around this card.
                onKeyDown={(event) => event.key === "Enter" && event.preventDefault()}
              />
            </div>
            <div>
              <label htmlFor={`${id}-kind`} className="text-xs font-medium text-muted-foreground">
                Kind
              </label>
              <select id={`${id}-kind`} className={cn(fieldClass, "mt-1")} value={kind} onChange={(event) => setKind(event.target.value as PostSourceKind | "")}>
                <option value="">All kinds</option>
                {kinds.map((each) => (
                  <option key={each} value={each}>
                    {KIND_LABELS[each]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <p role="status" className="text-xs text-muted-foreground">
            {list.isPending
              ? "Loading sources…"
              : list.isError
                ? ""
                : matches.length > ROWS
                  ? `Showing ${ROWS} of ${matches.length}. Search to narrow the list.`
                  : `${matches.length} ${matches.length === 1 ? "source" : "sources"}.`}
            {full ? ` ${MAX_SOURCES} is the most one post can use.` : ""}
          </p>
          {list.isError ? (
            <p role="alert" className="text-xs text-destructive">
              The sources could not be loaded.{" "}
              <button type="button" className={cn(linkClass, "min-h-6")} onClick={() => void list.refetch()}>
                Try again
              </button>
            </p>
          ) : null}
          {list.data?.unavailable.length ? (
            <p className="text-xs text-muted-foreground">Could not be read right now: {list.data.unavailable.map((each) => KIND_LABELS[each]).join(", ")}.</p>
          ) : null}

          {matches.length ? (
            <ul className="max-h-64 divide-y divide-border overflow-y-auto overscroll-contain rounded-md border border-border">
              {matches.slice(0, ROWS).map((option) => {
                const key = sourceKey(option);
                const checked = chosenKeys.has(key);
                return (
                  <li key={key}>
                    <label className="flex min-h-11 cursor-pointer items-start gap-2.5 px-3 py-2 text-sm hover:bg-muted/60 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60">
                      <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={checked} disabled={!checked && full} onChange={() => toggle(option)} />
                      <span className="min-w-0">
                        <span className="block break-words font-medium">{option.label}</span>
                        <span className="block break-words text-xs text-muted-foreground">
                          {KIND_LABELS[option.kind]}
                          {option.detail ? ` · ${option.detail}` : ""}
                        </span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </fieldset>
      </details>

      <div ref={previewRef} tabIndex={-1} role="group" aria-label="Post sources preview" className="rounded-md px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <p role="status" className={cn("text-xs text-muted-foreground", status && "pb-2 pt-1")}>
          {status}
        </p>
        {error ? (
          <p role="alert" className="pb-3 text-xs text-destructive">
            {error}{" "}
            <button type="button" className={cn(linkClass, "min-h-6")} onClick={() => void choose(value.chosen)}>
              Try again
            </button>
          </p>
        ) : null}
        {value.dropped.length ? (
          <p role="alert" className="pb-3 text-xs text-warning">
            Left out, because it is no longer public or could not be read: {value.dropped.join(", ")}.
          </p>
        ) : null}
        {value.preview?.items.length ? (
          <>
            <p className="pb-2 text-xs text-muted-foreground">This is the exact text sent to the AI Provider, in this order.</p>
            <ul className="space-y-2 pb-3">
              {value.preview.items.map((item) => (
                <li key={sourceKey(item)} className="rounded-md border border-border bg-muted/40 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 break-words text-sm font-medium">
                      {item.label} <span className="font-normal text-muted-foreground">({KIND_LABELS[item.kind]})</span>
                    </p>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => remove(sourceKey(item))}
                      aria-label={`Remove ${item.label}`}
                      className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                    >
                      <Icon name="x" className="size-[15px]" />
                    </button>
                  </div>
                  {isPrivateSourceKind(item.kind) ? (
                    <textarea
                      aria-label={`Text of ${item.label}`}
                      className={cn(textareaClass, "mt-2 text-xs")}
                      rows={8}
                      maxLength={MAX_SOURCE_LENGTH}
                      disabled={disabled}
                      value={drafts[sourceKey(item)] ?? item.text}
                      onChange={(event) => {
                        setDrafts((current) => ({ ...current, [sourceKey(item)]: event.target.value }));
                        onChange((current) => ({ ...current, confirmed: false }));
                      }}
                    />
                  ) : (
                  // Focusable, so the keyboard can scroll a long text.
                  <pre tabIndex={0} aria-label={`Text of ${item.label}`} className="mt-2 max-h-48 overflow-y-auto overscroll-contain whitespace-pre-wrap break-words font-sans text-xs text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    {item.text}
                  </pre>
                  )}
                </li>
              ))}
            </ul>
            {hasPrivate(value) ? (
              <div className="space-y-2 pb-3 text-xs">
                <p className="text-warning">
                  Private sources. Names, contact details, links and code are removed by pattern, which cannot find everything. Read the text and remove anything private that is left.
                </p>
                {Object.keys(drafts).length ? (
                  <button type="button" disabled={disabled} className={cn(linkClass, "min-h-6")} onClick={() => void choose(value.chosen)}>
                    Check the edited text
                  </button>
                ) : (
                  <label className="flex min-h-6 items-start gap-2 font-medium">
                    <input
                      type="checkbox"
                      className="mt-0.5 size-4 shrink-0 accent-primary"
                      disabled={disabled}
                      checked={value.confirmed ?? false}
                      onChange={(event) => {
                        const confirmed = event.target.checked;
                        onChange((current) => ({ ...current, confirmed }));
                      }}
                    />
                    I read this text and it may be sent to an AI provider.
                  </label>
                )}
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}
