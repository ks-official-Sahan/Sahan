import Link from "next/link";

import TrendChartLazy from "@/components/admin/dashboard/TrendChartLazy";
import { badgeClass, cardClass, tableClass, tableFrameClass, tdClass, thClass } from "@/components/admin/ui/styles";
import { dailyTotals, meterText, summarize, type GroupSummary, type LimitMeter } from "@/lib/ai/activity/analytics";
import { ANALYTICS_PERIODS, ANALYTICS_VIEWS, formatMicros, type AnalyticsPeriod, type AnalyticsView } from "@/lib/ai/activity/model";
import type { AiUsageDayRow } from "@/lib/data/ai-activity";

// The analytics part of Activity: usage against limits, averages, and trends.
// Every figure comes from the daily totals. Days and months are UTC; costs are
// estimates. Each chart has a table with the same numbers beside it.

const VIEW_TEXT: Record<AnalyticsView, string> = { provider: "Provider", model: "Model", purpose: "Purpose" };
const PERIOD_TEXT: Record<"daily" | "monthly", string> = { daily: "Today", monthly: "This month" };
const METRIC_TEXT: Record<LimitMeter["metric"], string> = { requests: "Attempts", tokens: "Tokens", cost: "Estimated cost" };
const DASH = "–";

// The same segmented look as the dashboard's date range (one primary button per view, DESIGN.md).
const SEGMENT = "flex max-w-full flex-wrap rounded-lg border border-border p-0.5 text-xs";
const SEGMENT_LINK = "rounded-md px-2.5 py-1 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const segmentLink = (selected: boolean) => `${SEGMENT_LINK} ${selected ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground"}`;

function analyticsHref(period: AnalyticsPeriod, view: AnalyticsView): string {
  return `/admin/ai/activity?${new URLSearchParams({ period: String(period), view }).toString()}`;
}

function formatAverage(value: number | null, format: (n: number) => string): string {
  return value === null ? DASH : format(value);
}

const count = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 1 });

function Meter({ meter }: { meter: LimitMeter }) {
  const width = meter.percent === null ? 0 : Math.min(100, meter.percent);
  return (
    <div className="space-y-1.5">
      <p className="text-sm">{meterText(meter)}</p>
      <div className="h-2 w-full rounded-full bg-muted" aria-hidden="true">
        <div className={`h-2 rounded-full ${meter.state === "reached" ? "bg-destructive" : "bg-primary"}`} style={{ width: `${width}%` }} />
      </div>
    </div>
  );
}

function TrendTable({ caption, rows }: { caption: string; rows: Array<{ day: string; requests: number; costMicros: number; unpriced: number }> }) {
  return (
    <div className={`${tableFrameClass} max-h-72 overflow-auto`} tabIndex={0} role="region" aria-label={`${caption}, scrollable table`}>
      <table className={tableClass}>
        <caption className="sr-only">{caption}</caption>
        <thead className="border-b border-border bg-muted/40">
          <tr>
            <th scope="col" className={thClass}>Day (UTC)</th>
            <th scope="col" className={thClass}>Attempts</th>
            <th scope="col" className={thClass}>Estimated cost</th>
            <th scope="col" className={thClass}>Unknown price</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((row) => (
            <tr key={row.day}>
              <td className={`${tdClass} text-sm`}>{row.day}</td>
              <td className={`${tdClass} text-sm tabular-nums`}>{row.requests}</td>
              <td className={`${tdClass} text-sm tabular-nums`}>{formatMicros(row.costMicros)}</td>
              <td className={`${tdClass} text-sm tabular-nums`}>{row.unpriced}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function GroupRow({ group, view }: { group: GroupSummary; view: AnalyticsView }) {
  return (
    <tr>
      <th scope="row" className={`${tdClass} text-left text-sm font-semibold`}>
        {view === "model" ? <code className="font-mono text-xs">{group.key}</code> : group.key}
      </th>
      <td className={`${tdClass} text-sm tabular-nums`}>{group.requests}</td>
      <td className={`${tdClass} text-sm tabular-nums`}>{group.failures}</td>
      <td className={`${tdClass} text-sm tabular-nums`}>{formatAverage(group.avgTokens, count)}</td>
      <td className={`${tdClass} text-sm tabular-nums`}>{formatAverage(group.avgCostMicros, formatMicros)}</td>
      <td className={`${tdClass} text-sm tabular-nums`}>{formatAverage(group.avgMs, (ms) => `${Math.round(ms)} ms`)}</td>
      <td className={`${tdClass} text-xs tabular-nums`}>
        {count(group.perDay.requests)} attempts · {formatMicros(group.perDay.costMicros)}
      </td>
      <td className={`${tdClass} text-xs tabular-nums`}>
        {count(group.perMonth.requests)} attempts · {formatMicros(group.perMonth.costMicros)}
      </td>
      <td className={`${tdClass} text-xs`}>{group.unpriced > 0 ? `${group.unpriced} ${group.unpriced === 1 ? "attempt" : "attempts"} with an unknown price` : "None"}</td>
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

  return (
    <section aria-labelledby="ai-analytics-title" className="space-y-6">
      <div className="space-y-1">
        <h2 id="ai-analytics-title" className="text-lg font-semibold">
          Usage analytics
        </h2>
        <p className="text-sm text-muted-foreground">
          Figures come from the daily totals, in UTC. Costs are estimates; the provider&apos;s invoice is the truth. An attempt is one call to a provider, so a request can make more than one.
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Period" className={SEGMENT}>
          {ANALYTICS_PERIODS.map((option) => (
            <Link key={option} href={analyticsHref(option, view)} aria-current={option === period ? "page" : undefined} className={segmentLink(option === period)}>
              Last {option} days
            </Link>
          ))}
        </nav>
        <nav aria-label="Group by" className={SEGMENT}>
          {ANALYTICS_VIEWS.map((option) => (
            <Link key={option} href={analyticsHref(period, option)} aria-current={option === view ? "page" : undefined} className={segmentLink(option === view)}>
              By {VIEW_TEXT[option].toLowerCase()}
            </Link>
          ))}
        </nav>
      </div>

      <dl className="grid gap-4 s640:grid-cols-4">
        <div className={`${cardClass} space-y-1`}>
          <dt className="text-xs text-muted-foreground">Attempts in {period} days</dt>
          <dd className="text-xl font-semibold tabular-nums">{sum((g) => g.requests)}</dd>
        </div>
        <div className={`${cardClass} space-y-1`}>
          <dt className="text-xs text-muted-foreground">Failures</dt>
          <dd className="text-xl font-semibold tabular-nums">{sum((g) => g.failures)}</dd>
        </div>
        <div className={`${cardClass} space-y-1`}>
          <dt className="text-xs text-muted-foreground">Estimated cost</dt>
          <dd className="text-xl font-semibold tabular-nums">{formatMicros(sum((g) => g.costMicros))}</dd>
        </div>
        <div className={`${cardClass} space-y-1`}>
          <dt className="text-xs text-muted-foreground">Unknown price</dt>
          <dd className="text-xl font-semibold tabular-nums">{sum((g) => g.unpriced)}</dd>
        </div>
      </dl>

      {groups.length === 0 ? (
        <p className="text-sm text-muted-foreground">No attempts in the last {period} days.</p>
      ) : (
        <div className={tableFrameClass}>
          <table className={tableClass}>
            <caption className="sr-only">Averages by {VIEW_TEXT[view].toLowerCase()}, last {period} days</caption>
            <thead className="border-b border-border bg-muted/40">
              <tr>
                <th scope="col" className={thClass}>{VIEW_TEXT[view]}</th>
                <th scope="col" className={thClass}>Attempts</th>
                <th scope="col" className={thClass}>Failures</th>
                <th scope="col" className={thClass}>Avg tokens per attempt</th>
                <th scope="col" className={thClass}>Avg estimated cost per priced attempt</th>
                <th scope="col" className={thClass}>Avg time per attempt</th>
                <th scope="col" className={thClass}>Per day</th>
                <th scope="col" className={thClass}>Per 30 days</th>
                <th scope="col" className={thClass}>Unknown price</th>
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

      <section aria-labelledby="ai-limits-title" className="space-y-3">
        <h3 id="ai-limits-title" className="text-base font-semibold">
          Usage against limits
        </h3>
        {configUnreadable ? (
          <p role="alert" className="text-sm text-destructive">The saved AI setup could not be read, so limits are not shown.</p>
        ) : meters.length === 0 ? (
          <p className="text-sm text-muted-foreground">No limit is set. Set one on a provider&apos;s page.</p>
        ) : (
          <ul className="grid gap-3 s768:grid-cols-2">
            {meters.map((meter) => (
              <li key={`${meter.scope}-${meter.providerId}-${meter.model ?? ""}-${meter.period}-${meter.metric}`} className={`${cardClass} space-y-2`}>
                <p className="text-sm font-semibold">
                  {meter.model ? <code className="font-mono text-xs">{meter.providerId} / {meter.model}</code> : meter.providerId}{" "}
                  <span className="font-normal text-muted-foreground">
                    · {PERIOD_TEXT[meter.period]} · {METRIC_TEXT[meter.metric]}
                  </span>
                </p>
                <Meter meter={meter} />
                {meter.state === "reached" ? <span className={`${badgeClass} text-destructive`}>Reached</span> : null}
              </li>
            ))}
          </ul>
        )}
        {near.length > 0 ? <p className="text-sm">{near.length} limit{near.length === 1 ? " is" : "s are"} at 80% or more. Review them above.</p> : null}
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section aria-labelledby="ai-trend-requests" className={`${cardClass} space-y-3`}>
          <h3 id="ai-trend-requests" className="text-base font-semibold">Attempts per day</h3>
          <TrendChartLazy days={chart} series={[{ key: "requests", label: "Attempts", color: "hsl(var(--chart-1))" }]} />
          <TrendTable caption={`Attempts per day, last ${period} days`} rows={totals} />
        </section>
        <section aria-labelledby="ai-trend-cost" className={`${cardClass} space-y-3`}>
          <h3 id="ai-trend-cost" className="text-base font-semibold">Estimated cost per day</h3>
          <TrendChartLazy days={chart} series={[{ key: "cost", label: "Estimated cost, $", color: "hsl(var(--chart-2))" }]} />
          <TrendTable caption={`Estimated cost per day, last ${period} days`} rows={totals} />
        </section>
      </div>
    </section>
  );
}

