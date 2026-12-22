import { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import EmptyState from "@/components/admin/ui/EmptyState";
import FreshState from "@/components/admin/ui/FreshState";
import PageHeader from "@/components/admin/ui/PageHeader";
import { badgeClass, badgeDangerClass, badgeSuccessClass, badgeWarningClass, buttonVariants, fieldClass, linkClass, tableClass, tableFrameClass, tdClass, thClass } from "@/components/admin/ui/styles";
import { analyticsDays, loadActivityAnalytics } from "@/lib/ai/activity/analytics";
import { activityCursor, activityHref, ACTIVITY_PAGE_SIZE, AI_PURPOSES, AI_RESULTS, costLabel, parseActivityQuery } from "@/lib/ai/activity/model";
import { readSavedConfig } from "@/lib/ai/runtime";
import { requirePermission } from "@/lib/auth/dal";
import { repos } from "@/lib/data";
import { formatDateTime } from "@/lib/admin/format";
import type { AiRequestView } from "@/lib/data/ai-activity";

import ActivityAnalytics from "./analytics";
import ChatSearches from "./searches";
import ActivitySkeleton from "./skeleton";

export const metadata: Metadata = {
  title: "AI activity",
  robots: "noindex, nofollow, nocache",
};

const RESULT_TEXT: Record<string, string> = { ok: "Answered", failed: "Failed", cancelled: "Cancelled" };

function ResultBadge({ row }: { row: AiRequestView }) {
  if (row.result === "ok") return <span className={badgeSuccessClass}>{RESULT_TEXT.ok}</span>;
  if (row.result === "cancelled") return <span className={badgeWarningClass}>{RESULT_TEXT.cancelled}</span>;
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <span className={badgeDangerClass}>{RESULT_TEXT.failed}</span>
      {row.errorClass ? <code className="font-mono text-xs text-muted-foreground">{row.errorClass}</code> : null}
    </span>
  );
}

function Tokens({ row }: { row: AiRequestView }) {
  if (row.inputTokens === null && row.outputTokens === null) return <span className="text-muted-foreground">Not reported</span>;
  return (
    <span className="whitespace-nowrap text-xs">
      {row.estimated ? "about " : ""}
      {row.inputTokens ?? "?"} in · {row.outputTokens ?? "?"} out
    </span>
  );
}

async function AiActivityContent({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requirePermission("viewAi");
  const { filter, before, period, view } = parseActivityQuery(await searchParams);
  const saved = await readSavedConfig();
  const config = saved.kind === "unreadable" ? { kind: "unreadable" as const } : { kind: "saved" as const, limits: saved.kind === "saved" ? saved.saved.config.limits : undefined };
  const [analytics, rows, searches] = await Promise.all([
    loadActivityAnalytics(config, period, { read: (from, to) => repos.aiActivity.usageBetween(from, to), now: new Date() }),
    repos.aiActivity.list({ ...filter, before }, ACTIVITY_PAGE_SIZE + 1),
    repos.chat.searchCounts(new Date(`${analyticsDays(new Date(), period)[0]}T00:00:00Z`)),
  ]);
  const hasMore = rows.length > ACTIVITY_PAGE_SIZE;
  const page = rows.slice(0, ACTIVITY_PAGE_SIZE);
  const last = page[page.length - 1];
  const nextHref = hasMore && last ? activityHref(filter, activityCursor(last)) : null;
  const filtered = Object.keys(filter).length > 0;

  return (
    <div className="space-y-8">
      <PageHeader
        title="AI activity"
        description="Usage, limits and every AI attempt, newest first. Days are UTC. Costs are estimates, and stay unknown when a price was unknown. Errors show as classes, never a provider's message."
      />

      <ActivityAnalytics
        rows={analytics.rows}
        days={analytics.days}
        meters={analytics.meters}
        period={period}
        view={view}
        configUnreadable={config.kind === "unreadable"}
      />

      <ChatSearches counts={searches} period={period} />

      <h2 className="text-lg font-semibold">Request log</h2>

      <form method="get" className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-card p-4">
        <input type="hidden" name="period" value={period} />
        <input type="hidden" name="view" value={view} />
        <div className="min-w-40 flex-1">
          <label htmlFor="provider" className="text-sm font-medium">Provider</label>
          <input id="provider" name="provider" defaultValue={filter.providerId} maxLength={40} placeholder="anthropic" className={`${fieldClass} mt-1.5`} />
        </div>
        <div className="min-w-40 flex-1">
          <label htmlFor="model" className="text-sm font-medium">Model</label>
          <input id="model" name="model" defaultValue={filter.model} maxLength={120} placeholder="claude-haiku-5-5" className={`${fieldClass} mt-1.5`} />
        </div>
        <div className="min-w-40 flex-1">
          <label htmlFor="purpose" className="text-sm font-medium">Purpose</label>
          <select id="purpose" name="purpose" defaultValue={filter.purpose ?? ""} className={`${fieldClass} mt-1.5`}>
            <option value="">All purposes</option>
            {AI_PURPOSES.map((purpose) => (
              <option key={purpose} value={purpose}>{purpose}</option>
            ))}
          </select>
        </div>
        <div className="min-w-40 flex-1">
          <label htmlFor="result" className="text-sm font-medium">Result</label>
          <select id="result" name="result" defaultValue={filter.result ?? ""} className={`${fieldClass} mt-1.5`}>
            <option value="">Any result</option>
            {AI_RESULTS.map((result) => (
              <option key={result} value={result}>{RESULT_TEXT[result]}</option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <button type="submit" className={buttonVariants.primary}>Filter</button>
          {filtered ? (
            <Link href="/admin/ai/activity" className={buttonVariants.secondary}>Clear</Link>
          ) : null}
        </div>
      </form>

      {page.length === 0 ? (
        <EmptyState
          title={filtered ? "No attempts match" : "No AI requests yet"}
          description={filtered ? "Try fewer filters." : "Attempts appear here after the chatbot or a blog AI tool answers or fails."}
        />
      ) : (
        <div className={tableFrameClass}>
          <table className={tableClass}>
            <thead className="border-b border-border bg-muted/40">
              <tr>
                <th scope="col" className={thClass}>When</th>
                <th scope="col" className={thClass}>Purpose</th>
                <th scope="col" className={thClass}>Provider and model</th>
                <th scope="col" className={`${thClass} hidden s640:table-cell`}>Effort</th>
                <th scope="col" className={`${thClass} hidden lg:table-cell`}>Tokens</th>
                <th scope="col" className={`${thClass} hidden s640:table-cell`}>Time</th>
                <th scope="col" className={thClass}>Result</th>
                <th scope="col" className={`${thClass} hidden lg:table-cell`}>Cost</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {page.map((row) => (
                <tr key={row.id}>
                  <td className={`${tdClass} text-xs s640:whitespace-nowrap`}>{formatDateTime(row.createdAt)}</td>
                  <td className={tdClass}><span className={badgeClass}>{row.purpose}</span></td>
                  <td className={tdClass}>
                    <div className="text-sm font-semibold">{row.providerId}</div>
                    {row.model ? <code className="font-mono text-xs text-muted-foreground">{row.model}</code> : <span className="text-xs text-muted-foreground">Model unknown</span>}
                    {/* Columns hidden on small screens are folded under the provider instead. */}
                    <div className="mt-1 text-xs text-muted-foreground s640:hidden">
                      {row.effort ?? "No effort"} · {row.ms} ms
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground lg:hidden">
                      <Tokens row={row} /> · {costLabel(row.costMicros)}
                    </div>
                  </td>
                  <td className={`${tdClass} hidden s640:table-cell text-sm`}>{row.effort ?? <span className="text-muted-foreground">None</span>}</td>
                  <td className={`${tdClass} hidden lg:table-cell`}><Tokens row={row} /></td>
                  <td className={`${tdClass} hidden s640:table-cell text-sm whitespace-nowrap`}>{row.ms} ms</td>
                  <td className={tdClass}><ResultBadge row={row} /></td>
                  <td className={`${tdClass} hidden lg:table-cell text-sm`}>{costLabel(row.costMicros)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <nav aria-label="Pages" className="flex items-center justify-between gap-3 text-sm">
        {before ? (
          <Link href={activityHref(filter)} className={linkClass}>Back to newest</Link>
        ) : (
          <span />
        )}
        {nextHref ? (
          <Link href={nextHref} className={linkClass}>Older attempts</Link>
        ) : null}
      </nav>
    </div>
  );
}

export default function AiActivityPage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <Suspense fallback={<ActivitySkeleton />}>
      <FreshState>
        <AiActivityContent searchParams={props.searchParams} />
      </FreshState>
    </Suspense>
  );
}
