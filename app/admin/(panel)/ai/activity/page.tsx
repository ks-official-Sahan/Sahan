import { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import Icon from "@/components/icons/Icon";
import EmptyState from "@/components/admin/ui/EmptyState";
import FreshState from "@/components/admin/ui/FreshState";
import PageHeader from "@/components/admin/ui/PageHeader";
import { badgeClass, badgeDangerClass, badgeSuccessClass, badgeWarningClass, buttonVariants, fieldClass, tableClass, tableFrameClass, tdClass, thClass } from "@/components/admin/ui/styles";
import { analyticsDays, loadActivityAnalytics } from "@/lib/ai/activity/analytics";
import { activityCursor, activityHref, ACTIVITY_PAGE_SIZE, AI_PURPOSES, AI_RESULTS, costLabel, formatMs, parseActivityQuery, purposeLabel } from "@/lib/ai/activity/model";
import { providerLabel } from "@/lib/ai/credentials/deps";
import { readSavedConfig } from "@/lib/ai/runtime";
import { requirePermission } from "@/lib/auth/dal";
import { repos } from "@/lib/data";
import { cn } from "@/lib/utils";
import { BUILTIN_ADAPTERS } from "@sahan-sac/ai-core/adapters";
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
      {row.inputTokens?.toLocaleString("en") ?? "?"} in · {row.outputTokens?.toLocaleString("en") ?? "?"} out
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
  const providerIds = BUILTIN_ADAPTERS.map((adapter) => adapter.id as string);
  // A provider from an old link stays selectable, so the form never hides an active filter.
  if (filter.providerId && !providerIds.includes(filter.providerId)) providerIds.push(filter.providerId);

  return (
    <div className="space-y-8">
      <PageHeader
        title="AI activity"
        description="What the AI features used, how close the limits are, and every attempt."
        actions={
          <a href="#log" className={buttonVariants.small}>
            Request log
            <Icon lucideIconName="ChevronDown" className="size-4" />
          </a>
        }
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

      <section id="log" aria-labelledby="log-title" className="scroll-mt-24 space-y-4">
        <div className="space-y-1">
          <h2 id="log-title" className="text-lg font-semibold tracking-tight">Request log</h2>
          <p className="max-w-[70ch] text-sm text-muted-foreground">Newest first. A cost stays unknown when the price was unknown. Errors show as classes, never a provider&apos;s message.</p>
        </div>

        {/* The #log on the action brings the reader back to the log after filtering. */}
        <form method="get" action="/admin/ai/activity#log" className="grid grid-cols-1 items-end gap-4 s480:grid-cols-2 lg:grid-cols-[repeat(4,minmax(0,1fr))_auto]">
          <input type="hidden" name="period" value={period} />
          <input type="hidden" name="view" value={view} />
          <div>
            <label htmlFor="provider" className="text-sm font-medium">Provider</label>
            <select id="provider" name="provider" defaultValue={filter.providerId ?? ""} className={`${fieldClass} mt-1.5`}>
              <option value="">All providers</option>
              {providerIds.map((id) => (
                <option key={id} value={id}>{providerLabel(id) ?? id}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="model" className="text-sm font-medium">Model</label>
            <input id="model" name="model" defaultValue={filter.model} maxLength={120} placeholder="claude-haiku-5-5" className={`${fieldClass} mt-1.5`} />
          </div>
          <div>
            <label htmlFor="purpose" className="text-sm font-medium">Purpose</label>
            <select id="purpose" name="purpose" defaultValue={filter.purpose ?? ""} className={`${fieldClass} mt-1.5`}>
              <option value="">All purposes</option>
              {AI_PURPOSES.map((purpose) => (
                <option key={purpose} value={purpose}>{purposeLabel(purpose)}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="result" className="text-sm font-medium">Result</label>
            <select id="result" name="result" defaultValue={filter.result ?? ""} className={`${fieldClass} mt-1.5`}>
              <option value="">Any result</option>
              {AI_RESULTS.map((result) => (
                <option key={result} value={result}>{RESULT_TEXT[result]}</option>
              ))}
            </select>
          </div>
          <div className="flex gap-2">
            <button type="submit" className={cn(buttonVariants.small, "h-11")}>Filter</button>
            {filtered ? (
              <Link href="/admin/ai/activity#log" className={cn(buttonVariants.small, "h-11")}>Clear</Link>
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
                  <th scope="col" className={`${thClass} hidden s640:table-cell`}>When</th>
                  <th scope="col" className={`${thClass} hidden s640:table-cell`}>Purpose</th>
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
                  <tr key={row.id} className="transition-colors hover:bg-muted/40">
                    <td className={`${tdClass} hidden whitespace-nowrap text-xs s640:table-cell`}>{formatDateTime(row.createdAt)}</td>
                    <td className={`${tdClass} hidden s640:table-cell`}><span className={badgeClass}>{purposeLabel(row.purpose)}</span></td>
                    <td className={tdClass}>
                      <div className="text-sm font-semibold">{providerLabel(row.providerId) ?? row.providerId}</div>
                      {row.model ? <code className="font-mono text-xs text-muted-foreground">{row.model}</code> : <span className="text-xs text-muted-foreground">Model unknown</span>}
                      {/* Columns hidden on small screens are folded under the provider instead. */}
                      <div className="mt-1 text-xs text-muted-foreground s640:hidden">
                        {formatDateTime(row.createdAt)} · {purposeLabel(row.purpose)}
                      </div>
                      <div className="mt-1 text-xs text-muted-foreground s640:hidden">
                        {row.effort ?? "No effort"} · {formatMs(row.ms)}
                      </div>
                      <div className="mt-1 text-xs text-muted-foreground lg:hidden">
                        <Tokens row={row} /> · {costLabel(row.costMicros)}
                      </div>
                    </td>
                    <td className={`${tdClass} hidden s640:table-cell text-sm`}>{row.effort ?? <span className="text-muted-foreground">None</span>}</td>
                    <td className={`${tdClass} hidden lg:table-cell`}><Tokens row={row} /></td>
                    <td className={`${tdClass} hidden s640:table-cell text-sm whitespace-nowrap`}>{formatMs(row.ms)}</td>
                    <td className={tdClass}><ResultBadge row={row} /></td>
                    <td className={`${tdClass} hidden lg:table-cell text-sm`}>{costLabel(row.costMicros)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {before || nextHref ? (
          <nav aria-label="Pages" className="flex items-center justify-between gap-3 text-sm">
            {before ? (
              <Link href={`${activityHref(filter)}#log`} className={buttonVariants.small}>Back to newest</Link>
            ) : (
              <span />
            )}
            {nextHref ? (
              <Link href={`${nextHref}#log`} className={buttonVariants.small}>Older attempts</Link>
            ) : null}
          </nav>
        ) : null}
      </section>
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
