import Link from "next/link";
import type { ReactNode } from "react";

import TrendChartLazy from "@/components/admin/dashboard/TrendChartLazy";
import { Figure, FigureStrip } from "@/components/admin/ui/FigureStrip";
import Notice from "@/components/admin/ui/Notice";
import { badgeDangerClass, badgeWarningClass, listFrameClass, segmentClass, segmentItemClass, tableClass, tableFrameClass, tdClass, thClass } from "@/components/admin/ui/styles";
import { dailyTotals, meterText, summarize, type GroupSummary, type LimitMeter } from "@/lib/ai/activity/analytics";
import { ANALYTICS_PERIODS, ANALYTICS_VIEWS, formatMicros, formatMs, purposeLabel, type AnalyticsPeriod, type AnalyticsView } from "@/lib/ai/activity/model";
import { providerLabel } from "@/lib/ai/credentials/deps";
import type { AiUsageDayRow } from "@/lib/data/ai-activity";

// The analytics part of Activity: usage against limits, averages, and trends.
// Every figure comes from the daily totals. Days and months are UTC; costs are
// estimates. Each chart has a table with the same numbers beside it.

const VIEW_TEXT: Record<AnalyticsView, string> = { provider: "Provider", model: "Model", purpose: "Purpose" };
const PERIOD_TEXT: Record<"daily" | "monthly", string> = { daily: "Today", monthly: "This month" };
const METRIC_TEXT: Record<LimitMeter["metric"], string> = { requests: "Attempts", tokens: "Tokens", cost: "Estimated cost" };
const DASH = "–";

function analyticsHref(period: AnalyticsPeriod, view: AnalyticsView): string {
  return `/admin/ai/activity?${new URLSearchParams({ period: String(period), view }).toString()}`;
}

function formatAverage(value: number | null, format: (n: number) => string): string {
  return value === null ? DASH : format(value);
}

const count = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 1 });

const METER_FILL: Record<LimitMeter["state"], string> = { ok: "bg-foreground/60", near: "bg-warning", reached: "bg-destructive", unknown: "bg-foreground/60" };

function Meter({ meter }: { meter: LimitMeter }) {
  const width = meter.percent === null ? 0 : Math.min(100, meter.percent);
  return (
    <div className="space-y-2">
      <p className="text-sm tabular-nums">{meterText(meter)}</p>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <div className={`h-full rounded-full ${METER_FILL[meter.state]}`} style={{ width: `${width}%` }} />
      </div>
    </div>
  );
}

type Day = { day: string; requests: number; costMicros: number; unpriced: number };

/** One trend: its chart when there is something to draw, and the same numbers as a table, one click away. */
function Trend({ id, title, caption, rows, columns, chart }: { id: string; title: string; caption: string; rows: Day[]; columns: Array<{ head: string; cell: (row: Day) => string | number }>; chart: ReactNode }) {
  return (
    <section aria-labelledby={id} className={listFrameClass}>
      <h3 id={id} className="px-5 pt-5 text-base font-semibold s640:px-6">
        {title}
      </h3>
      {chart ? <div className="px-3 pt-4 s640:px-4">{chart}</div> : <p className="px-5 pt-2 text-sm text-muted-foreground s640:px-6">Nothing to draw in this period.</p>}
      <details className="mt-3 border-t border-border">
        <summary className="admin-disclosure min-h-11 px-5 text-sm s640:px-6">
          Numbers by day<span className="sr-only">: {title}</span>
        </summary>
        <div className="max-h-60 overflow-auto overscroll-contain border-t border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring" tabIndex={0} role="region" aria-label={`${caption}, scrollable table`}>
          <table className="w-full text-left text-sm">
            <caption className="sr-only">{caption}</caption>
            <thead className="sticky top-0 bg-card shadow-[inset_0_-1px_0_hsl(var(--border))]">
              <tr>
                <th scope="col" className={`${thClass} pl-5 s640:pl-6`}>Day (UTC)</th>
                {columns.map((column) => (
                  <th key={column.head} scope="col" className={`${thClass} text-right last:pr-5 s640:last:pr-6`}>{column.head}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((row) => (
                <tr key={row.day}>
                  <td className="py-2 pl-5 pr-3 tabular-nums s640:pl-6">{row.day}</td>
                  {columns.map((column) => (
                    <td key={column.head} className="px-3 py-2 text-right tabular-nums last:pr-5 s640:last:pr-6">{column.cell(row)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

/** The group as a person reads it; a model keeps its exact id. */
function groupName(key: string, view: AnalyticsView): string {
  return view === "provider" ? (providerLabel(key) ?? key) : view === "purpose" ? purposeLabel(key) : key;
}

function GroupRow({ group, view }: { group: GroupSummary; view: AnalyticsView }) {
  const avgCost = formatAverage(group.avgCostMicros, formatMicros);
  const avgMs = formatAverage(group.avgMs, formatMs);
  return (
    <tr>
      <th scope="row" className={`${tdClass} text-left text-sm font-semibold`}>
        {view === "model" ? <code className="break-all font-mono text-xs">{group.key}</code> : groupName(group.key, view)}
        {/* Columns hidden on small screens are folded in here instead. */}
        <span className="mt-1 block text-xs font-normal text-muted-foreground s640:hidden">
          {avgCost} and {avgMs} per attempt
        </span>
        <span className="mt-1 block text-xs font-normal text-muted-foreground lg:hidden">
          {formatAverage(group.avgTokens, count)} tokens per attempt{group.unpriced > 0 ? ` · ${group.unpriced} with an unknown price` : ""}
        </span>
        <span className="mt-1 block text-xs font-normal text-muted-foreground s1280:hidden">
          Per day: {count(group.perDay.requests)} attempts, {formatMicros(group.perDay.costMicros)}. Per 30 days: {count(group.perMonth.requests)} attempts, {formatMicros(group.perMonth.costMicros)}.
        </span>
      </th>
      <td className={`${tdClass} text-right tabular-nums`}>{count(group.requests)}</td>
      <td className={`${tdClass} text-right tabular-nums ${group.failures > 0 ? "font-semibold text-destructive" : ""}`}>{count(group.failures)}</td>
      <td className={`${tdClass} hidden text-right tabular-nums lg:table-cell`}>{formatAverage(group.avgTokens, count)}</td>
      <td className={`${tdClass} hidden text-right tabular-nums s640:table-cell`}>{avgCost}</td>
      <td className={`${tdClass} hidden text-right tabular-nums s640:table-cell`}>{avgMs}</td>
      <td className={`${tdClass} hidden text-right tabular-nums s1280:table-cell`}>
        {count(group.perDay.requests)}
        <span className="block text-xs text-muted-foreground">{formatMicros(group.perDay.costMicros)}</span>
      </td>
      <td className={`${tdClass} hidden text-right tabular-nums s1280:table-cell`}>
        {count(group.perMonth.requests)}
        <span className="block text-xs text-muted-foreground">{formatMicros(group.perMonth.costMicros)}</span>
      </td>
      <td className={`${tdClass} hidden text-right tabular-nums lg:table-cell`}>{count(group.unpriced)}</td>
    </tr>
  );
}

export default function ActivityAnalytics({
  rows,
  days,
  meters,
  period,
  view,
  configUnreadable,
}: {
  rows: AiUsageDayRow[];
  days: string[];
  meters: LimitMeter[];
  period: AnalyticsPeriod;
  view: AnalyticsView;
  configUnreadable: boolean;
}) {
  const groups = summarize(rows, days, view);
  const totals = dailyTotals(rows, days);
  const chart = totals.map((t) => ({ day: t.day, requests: t.requests, cost: t.costMicros / 1_000_000 }));
  const sum = (pick: (g: GroupSummary) => number) => groups.reduce((total, g) => total + pick(g), 0);
  const near = meters.filter((m) => m.state === "near" || m.state === "reached");
  const attempts = sum((g) => g.requests);
  const failures = sum((g) => g.failures);

  return (
    <section aria-labelledby="ai-analytics-title" className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0 flex-1 basis-72 space-y-1">
          <h2 id="ai-analytics-title" className="text-lg font-semibold tracking-tight">
            Usage analytics
          </h2>
          <p className="max-w-[70ch] text-sm text-muted-foreground">
            Figures come from the daily totals, in UTC. Costs are estimates; the provider&apos;s invoice is the truth. An attempt is one call to a provider, so a request can make more than one.
          </p>
        </div>
        <nav aria-label="Period" className={segmentClass}>
          {ANALYTICS_PERIODS.map((option) => (
            <Link key={option} href={analyticsHref(option, view)} scroll={false} aria-current={option === period ? "page" : undefined} className={segmentItemClass(option === period)}>
              Last {option} days
            </Link>
          ))}
        </nav>
      </div>

      <FigureStrip className="gap-px bg-border s640:grid-cols-4 lg:grid-cols-4 lg:divide-x-0 [&>*]:bg-card">
        <Figure label={`Attempts in ${period} days`}>{count(attempts)}</Figure>
        <Figure label="Failures" tone={failures > 0 ? "text-destructive" : undefined}>
          {count(failures)}
        </Figure>
        <Figure label="Estimated cost">{formatMicros(sum((g) => g.costMicros))}</Figure>
        <Figure label="Unknown price">{count(sum((g) => g.unpriced))}</Figure>
      </FigureStrip>

      <section aria-labelledby="ai-limits-title" className="space-y-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h3 id="ai-limits-title" className="text-base font-semibold">
            Usage against limits
          </h3>
          {near.length > 0 ? <p className="text-sm text-warning">{near.length} limit{near.length === 1 ? " is" : "s are"} at 80% or more.</p> : null}
        </div>
        {configUnreadable ? (
          <Notice tone="danger" alert>The saved AI setup could not be read, so limits are not shown.</Notice>
        ) : meters.length === 0 ? (
          <p className="text-sm text-muted-foreground">No limit is set. Set one on a provider&apos;s page.</p>
        ) : (
          <ul className={`${listFrameClass} divide-y divide-border`}>
            {meters.map((meter) => (
              <li key={`${meter.scope}-${meter.providerId}-${meter.model ?? ""}-${meter.period}-${meter.metric}`} className="grid gap-x-6 gap-y-3 px-5 py-4 s768:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] s768:items-center">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                    <span className="min-w-0 break-all">{providerLabel(meter.providerId) ?? meter.providerId}{meter.model ? <code className="ml-2 font-mono text-xs font-normal">{meter.model}</code> : null}</span>
                    {meter.state === "reached" ? <span className={badgeDangerClass}>Reached</span> : meter.state === "near" ? <span className={badgeWarningClass}>Near</span> : null}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {PERIOD_TEXT[meter.period]} · {METRIC_TEXT[meter.metric]}
                  </p>
                </div>
                <Meter meter={meter} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="ai-averages-title" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 id="ai-averages-title" className="text-base font-semibold">
            Averages
          </h3>
          <nav aria-label="Group by" className={segmentClass}>
            {ANALYTICS_VIEWS.map((option) => (
              <Link key={option} href={analyticsHref(period, option)} scroll={false} aria-current={option === view ? "page" : undefined} className={segmentItemClass(option === view)}>
                By {VIEW_TEXT[option].toLowerCase()}
              </Link>
            ))}
          </nav>
        </div>
        {groups.length === 0 ? (
          <p className="text-sm text-muted-foreground">No attempts in the last {period} days.</p>
        ) : (
          <div className={tableFrameClass}>
            <table className={tableClass}>
              <caption className="sr-only">Averages by {VIEW_TEXT[view].toLowerCase()}, last {period} days</caption>
              <thead className="border-b border-border bg-muted/40">
                <tr>
                  <th scope="col" className={thClass}>{VIEW_TEXT[view]}</th>
                  <th scope="col" className={`${thClass} text-right`}>Attempts</th>
                  <th scope="col" className={`${thClass} text-right`}>Failures</th>
                  <th scope="col" className={`${thClass} hidden text-right lg:table-cell`}>Avg tokens</th>
                  <th scope="col" className={`${thClass} hidden text-right s640:table-cell`}>Avg estimated cost</th>
                  <th scope="col" className={`${thClass} hidden text-right s640:table-cell`}>Avg time</th>
                  <th scope="col" className={`${thClass} hidden text-right s1280:table-cell`}>Attempts per day</th>
                  <th scope="col" className={`${thClass} hidden text-right s1280:table-cell`}>Attempts per 30 days</th>
                  <th scope="col" className={`${thClass} hidden text-right lg:table-cell`}>Unknown price</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {groups.map((group) => (
                  <GroupRow key={group.key} group={group} view={view} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Trend
          id="ai-trend-requests"
          title="Attempts per day"
          caption={`Attempts per day, last ${period} days`}
          rows={totals}
          columns={[{ head: "Attempts", cell: (row) => count(row.requests) }]}
          chart={attempts > 0 ? <TrendChartLazy days={chart} series={[{ key: "requests", label: "Attempts", color: "hsl(var(--chart-1))" }]} /> : null}
        />
        <Trend
          id="ai-trend-cost"
          title="Estimated cost per day"
          caption={`Estimated cost per day, last ${period} days`}
          rows={totals}
          columns={[
            { head: "Estimated cost", cell: (row) => formatMicros(row.costMicros) },
            { head: "Unknown price", cell: (row) => count(row.unpriced) },
          ]}
          chart={chart.some((day) => day.cost > 0) ? <TrendChartLazy decimals days={chart} series={[{ key: "cost", label: "Estimated cost, $", color: "hsl(var(--chart-2))" }]} /> : null}
        />
      </div>
    </section>
  );
}
