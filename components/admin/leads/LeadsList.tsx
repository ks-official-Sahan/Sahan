"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";
import { TrainingBadge, TrainingFilterSelect } from "@/components/admin/chatbot/TrainingControl";
import type { TrainingFilter, TrainingStatuses } from "@/lib/chatbot/knowledge/tags";
import type { InquiryRow as Inquiry } from "@/lib/data/inquiries";

import { cn } from "@/lib/utils";
import { badgeClass, badgeDangerClass, badgeWarningClass, buttonVariants, fieldClass, linkClass, tableClass, tableFrameClass, tdClass, thClass } from "@/components/admin/ui/styles";
import { countText, formatDateTime } from "@/lib/admin/format";

// A neutral badge matches every other admin list (see users/sessions pages);
// SPAM alone gets a destructive tint so it still stands out at a glance.

interface LeadsListProps {
  inquiries: Inquiry[];
  total: number;
  page: number;
  totalPages: number;
  status?: string;
  source?: string;
  search?: string;
  /** By lead id: a Draft answer written from it is in the Knowledge. */
  training: TrainingStatuses;
  trainingFilter: TrainingFilter | undefined;
}

const STATUS_FILTERS = [
  { value: "", label: "All" },
  { value: "NEW", label: "New" },
  { value: "CONTACTED", label: "Contacted" },
  { value: "CLOSED", label: "Closed" },
  { value: "SPAM", label: "Spam" },
] as const;

export function LeadsList({ inquiries, total, page, totalPages, status, source, search, training, trainingFilter }: LeadsListProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const searchTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(searchTimer.current), []);

  const updateFilter = (key: string, value: string | undefined) => {
    const params = new URLSearchParams(searchParams);
    if (value) {
      params.set(key, value);
    } else {
      params.delete(key);
    }
    params.set("page", "1");
    router.push(`/admin/leads?${params.toString()}`);
  };

  const goToPage = (newPage: number) => {
    const params = new URLSearchParams(searchParams);
    params.set("page", String(newPage));
    router.push(`/admin/leads?${params.toString()}`);
  };

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        {/* Five choices fit on screen, so they are shown, not hidden in a menu. */}
        <div role="group" aria-label="Filter by status" className="no-scrollbar flex max-w-full gap-1 overflow-x-auto overscroll-x-contain rounded-full border border-border bg-card p-1">
          {STATUS_FILTERS.map((filter) => {
            const current = (status || "") === filter.value;
            return (
              <button
                key={filter.value}
                type="button"
                aria-pressed={current}
                onClick={() => updateFilter("status", filter.value)}
                className={cn(
                  "h-9 shrink-0 rounded-full px-4 text-sm font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(pointer:coarse)]:h-11",
                  current ? "bg-muted text-foreground ring-1 ring-inset ring-foreground/25" : "text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                {filter.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          aria-pressed={source === "privacy-request"}
          onClick={() => updateFilter("source", source ? undefined : "privacy-request")}
          className={cn(
            "h-11 shrink-0 rounded-full border border-border px-4 text-sm font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            source ? "bg-muted text-foreground ring-1 ring-inset ring-foreground/25" : "bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
          )}
        >
          Data requests
        </button>

        <input
          type="search" enterKeyHint="search"
          aria-label="Search leads"
          placeholder="Name, email, topic or message"
          defaultValue={search}
          // Filters as you type (300ms after the last key); Enter still works at once.
          onChange={(e) => {
            const value = e.target.value;
            window.clearTimeout(searchTimer.current);
            searchTimer.current = window.setTimeout(() => updateFilter("search", value.trim()), 300);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              window.clearTimeout(searchTimer.current);
              updateFilter("search", (e.target as HTMLInputElement).value.trim());
            }
          }}
          className={cn(fieldClass, "min-w-[12rem] flex-1")}
        />

        <TrainingFilterSelect value={trainingFilter} filters={["used", "unused"]} />

        <a href="/api/admin/export/leads" className={buttonVariants.secondary}>
          Export CSV
        </a>
      </div>

      {/* Table */}
      {/* Under 640px a six-column table hides its last columns off screen; each
          lead is a row that shows what triage needs: who, what, state, when. */}
      <ul className="admin-cascade divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card shadow-[var(--admin-lift)] s640:hidden">
        {inquiries.length === 0 ? (
          <li className="px-4 py-8 text-center text-sm text-muted-foreground">No inquiries match these filters.</li>
        ) : (
          inquiries.map((inquiry) => (
            <li key={inquiry.id}>
              <Link href={`/admin/leads/${inquiry.id}`} className="flex min-h-16 items-center gap-3 px-4 py-3 transition-colors active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{inquiry.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {inquiry.topic || "General"} · {formatDateTime(inquiry.createdAt)}
                  </span>
                  <TrainingBadge status={training[inquiry.id]} />
                </span>
                <span className={inquiry.status === "SPAM" ? badgeDangerClass : inquiry.status === "NEW" ? badgeWarningClass : badgeClass}>
                  {STATUS_FILTERS.find((filter) => filter.value === inquiry.status)?.label ?? inquiry.status}
                </span>
              </Link>
            </li>
          ))
        )}
      </ul>

      <div className={cn(tableFrameClass, "hidden s640:block")}>
        <table className={tableClass}>
          <thead className="border-b border-border bg-muted/40">
            <tr>
              <th scope="col" className={thClass}>
                Name
              </th>
              <th scope="col" className={thClass}>
                Email
              </th>
              <th scope="col" className={thClass}>
                Topic
              </th>
              <th scope="col" className={thClass}>
                Status
              </th>
              <th scope="col" className={thClass}>
                Spam score
              </th>
              <th scope="col" className={thClass}>
                Date
              </th>
            </tr>
          </thead>
          <tbody className="admin-cascade divide-y divide-border">
            {inquiries.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-8 text-center text-sm text-muted-foreground">
                  No inquiries match these filters.
                </td>
              </tr>
            ) : (
              inquiries.map((inquiry) => (
                <tr key={inquiry.id} className="transition-colors duration-100 hover:bg-muted/60">
                  <td className={tdClass}>
                    <Link href={`/admin/leads/${inquiry.id}`} className={linkClass}>
                      {inquiry.name}
                    </Link>
                    <span className="mt-1 block empty:hidden">
                      <TrainingBadge status={training[inquiry.id]} />
                    </span>
                  </td>
                  <td className={`${tdClass} break-all text-muted-foreground`}>{inquiry.email}</td>
                  <td className={tdClass}>{inquiry.topic || "-"}</td>
                  <td className={tdClass}>
                    <span className={inquiry.status === "SPAM" ? badgeDangerClass : inquiry.status === "NEW" ? badgeWarningClass : badgeClass}>
                      {STATUS_FILTERS.find((filter) => filter.value === inquiry.status)?.label ?? inquiry.status}
                    </span>
                  </td>
                  <td className={tdClass}>
                    {/* The number is the content; the bar only shows it at a glance. */}
                    <div className="flex items-center gap-2">
                      <span className="w-6 text-right text-xs tabular-nums text-muted-foreground">{inquiry.spamScore}</span>
                      <div aria-hidden="true" className="h-1.5 w-12 overflow-hidden rounded-full bg-muted">
                        <div className="h-full rounded-full bg-destructive" style={{ width: `${Math.min(inquiry.spamScore, 100)}%` }} />
                      </div>
                    </div>
                  </td>
                  <td className={`${tdClass} text-xs text-muted-foreground`}>
                    {formatDateTime(inquiry.createdAt)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm text-muted-foreground">
          Showing {inquiries.length === 0 ? 0 : (page - 1) * 50 + 1} to {Math.min(page * 50, total)} of {countText(total, "inquiry", "inquiries")}
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => goToPage(Math.max(1, page - 1))}
            disabled={page <= 1}
            className={buttonVariants.small}
          >
            Previous
          </button>
          <span className="whitespace-nowrap px-1 py-2 text-sm tabular-nums">
            {page} of {totalPages}
          </span>
          <button
            onClick={() => goToPage(Math.min(totalPages, page + 1))}
            disabled={page >= totalPages}
            className={buttonVariants.small}
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
}
