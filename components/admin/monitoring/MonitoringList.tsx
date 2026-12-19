import Link from "next/link";
import type { ReactNode } from "react";

import Icon from "@/components/icons/Icon";
import ActionForm, { SubmitButton } from "@/components/admin/ui/ActionForm";
import EmptyState from "@/components/admin/ui/EmptyState";
import { buttonVariants, cardClass } from "@/components/admin/ui/styles";
import { createProductAction, runChecksAction } from "@/lib/actions/monitoring";
import type { IncidentRow, ProductWithMonitors } from "@/lib/data/monitoring";
import { relativeTime } from "@/lib/admin/format";
import { fleetSummary, previewUrl, productFigures, productHealth } from "@/lib/monitoring/summary";
import { cn } from "@/lib/utils";

import IncidentList from "./IncidentList";
import { HealthBadge, latencyRangeText, ms, pct, ProductForm, Sparkline, STATUS, summaryReset, uptimeTone } from "./shared";
import { SiteThumbnail } from "./SitePreview";

type Works = Array<{ id: string; title: string }>;

/** Page header action: run every check. The one primary, and only once there is something to run. */
export function MonitoringActions({ products, canWrite }: { products: ProductWithMonitors[]; canWrite: boolean }) {
  if (!canWrite) return null;
  return (
    <ActionForm action={runChecksAction} showMessage={true}>
      <SubmitButton variant={products.some((p) => p.monitors.length > 0) ? "primary" : "secondary"} pendingLabel="Running...">
        Run all checks
      </SubmitButton>
    </ActionForm>
  );
}

function Figure({ label, children, tone }: { label: string; children: ReactNode; tone?: string }) {
  return (
    <div className="min-w-0 px-5 py-4">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className={cn("mt-1.5 text-2xl font-light tabular-nums tracking-tight", tone)}>{children}</dd>
    </div>
  );
}

/** One Product as a card: a live thumbnail of its site, its roll-up health and brief figures. The whole card opens the Product page. */
function ProductCard({ product, now }: { product: ProductWithMonitors; now: number }) {
  const figures = productFigures(product.monitors);
  const health = productHealth(product.monitors);
  const url = product.monitors.map(previewUrl).find(Boolean) ?? null;
  // The trend shown is the least healthy enabled Monitor's: the same one the Uptime figure reports.
  const trend = product.monitors.filter((m) => m.enabled).sort((a, b) => (a.uptime24h ?? 101) - (b.uptime24h ?? 101))[0]?.sparkline ?? [];

  return (
    <li className="group/card relative flex flex-col overflow-hidden rounded-2xl border border-border bg-card transition-[border-color,transform] duration-150 ease-[var(--ease-out)] hover:border-foreground/25 motion-safe:has-[a:active]:scale-[0.985]">
      {url ? (
        <SiteThumbnail url={url} />
      ) : (
        <div aria-hidden="true" className="grid aspect-[16/10] place-items-center bg-muted text-muted-foreground">
          <Icon lucideIconName="Monitor" className="size-6" />
        </div>
      )}
      <div className="flex flex-1 flex-col gap-4 border-t border-border p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="truncate text-base font-semibold tracking-tight">
              {/* Stretched link: the card is one target, and its name is the link text. */}
              <Link href={`/admin/monitoring/${product.id}`} className="rounded-sm after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring">
                {product.name}
              </Link>
            </h3>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">{url ? new URL(url).host : product.slug}</p>
          </div>
          <HealthBadge health={health} />
        </div>

        {product.monitors.length > 0 ? (
          <>
            <ul aria-label="Monitors" className="flex flex-wrap gap-1.5">
              {product.monitors.map((m) => (
                <li key={m.id} title={`${m.name}: ${STATUS[m.status].label}${m.enabled ? "" : " (paused)"}`} className={cn("h-1.5 w-6 rounded-full", m.enabled ? STATUS[m.status].dot : "bg-muted-foreground/30")}>
                  <span className="sr-only">{`${m.name}: ${STATUS[m.status].label}${m.enabled ? "" : ", paused"}`}</span>
                </li>
              ))}
            </ul>
            {/* mt-auto pins the figures to the card foot even when there is no trend yet. */}
            <div className="mt-auto">
              <Sparkline values={trend} className="h-8 w-full" label={`Latency over the last 24 hours: ${latencyRangeText(trend)}`} />
            </div>
            <dl className="grid grid-cols-3 gap-3 text-sm tabular-nums">
              <div>
                <dt className="text-xs text-muted-foreground">Up</dt>
                <dd className="mt-0.5 font-medium">
                  {figures.up}/{figures.total}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Uptime 24h</dt>
                <dd className={cn("mt-0.5 font-medium", uptimeTone(figures.worstUptime24h))}>{pct(figures.worstUptime24h)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Latency</dt>
                <dd className="mt-0.5 font-medium">{ms(figures.meanLatencyMs)}</dd>
              </div>
            </dl>
            <p className="text-xs text-muted-foreground">
              {figures.openIncidents > 0 ? <span className="font-semibold text-destructive">{figures.openIncidents} open {figures.openIncidents === 1 ? "incident" : "incidents"} · </span> : null}
              {figures.lastCheckedAt ? `Checked ${relativeTime(figures.lastCheckedAt, now)}` : "Not checked yet"}
            </p>
          </>
        ) : (
          <p className="mt-auto text-sm text-muted-foreground">No Monitors yet. Open to add one.</p>
        )}
      </div>
    </li>
  );
}

export function MonitoringList({ products, incidents, works, canWrite, now }: { products: ProductWithMonitors[]; incidents: IncidentRow[]; works: Works; canWrite: boolean; now: number }) {
  const fleet = fleetSummary(products);
  // Worst first: a Product with a Down Monitor is the one to look at.
  const rank = { down: 0, unknown: 1, up: 2, empty: 3 } as const;
  const sorted = products
    .map((product) => ({ product, rank: rank[productHealth(product.monitors).state] }))
    .sort((a, b) => a.rank - b.rank || a.product.name.localeCompare(b.product.name))
    .map(({ product }) => product);

  return (
    <div className="space-y-8">
      {fleet.monitors > 0 ? (
        <dl className={cn(cardClass, "grid grid-cols-2 divide-border overflow-hidden p-0 s640:grid-cols-3 lg:grid-cols-5 lg:divide-x [&>*]:border-border max-lg:[&>*]:border-b")}>
          <Figure label="Products">{fleet.products}</Figure>
          <Figure label="Monitors up">
            {fleet.up}
            <span className="text-base text-muted-foreground">/{fleet.monitors}</span>
          </Figure>
          <Figure label="Down now" tone={fleet.down > 0 ? "font-normal text-destructive" : undefined}>
            {fleet.down}
          </Figure>
          <Figure label="Open incidents" tone={fleet.openIncidents > 0 ? "font-normal text-destructive" : undefined}>
            {fleet.openIncidents}
          </Figure>
          <Figure label="Uptime 24h (avg)" tone={uptimeTone(fleet.meanUptime24h)}>
            {pct(fleet.meanUptime24h)}
          </Figure>
        </dl>
      ) : null}

      <section aria-labelledby="products-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="products-heading" className="text-lg font-semibold tracking-tight">
            Products
          </h2>
          {canWrite ? (
            // Opens in the page flow: a floating panel here covered the cards below it.
            <details className="group/new w-full s640:w-auto open:w-full">
              <summary className={cn(buttonVariants.small, summaryReset, "ml-auto w-fit group-open/new:bg-muted")}>
                <Icon lucideIconName="Plus" className="size-4" />
                New product
              </summary>
              <div className={cn(cardClass, "ml-auto mt-3 max-w-xl")}>
                <ProductForm action={createProductAction} works={works} submitLabel="Create product" />
              </div>
            </details>
          ) : null}
        </div>
        {products.length === 0 ? (
          <EmptyState title="No Products yet" description="Add a Product, then give it Monitors." />
        ) : (
          <ul className="grid gap-4 s640:grid-cols-2 s1280:grid-cols-3">
            {sorted.map((product) => (
              <ProductCard key={product.id} product={product} now={now} />
            ))}
          </ul>
        )}
      </section>

      {products.length > 0 ? (
        <section aria-labelledby="incidents-heading" className={cardClass}>
          <h2 id="incidents-heading" className="text-lg font-semibold tracking-tight">
            Recent incidents
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">Across every Product. Ongoing first, then the most recently resolved. Kept for 90 days.</p>
          <div className="mt-5">
            <IncidentList incidents={incidents} now={now} showProduct empty="No incidents in the last 90 days." />
          </div>
        </section>
      ) : null}
    </div>
  );
}
