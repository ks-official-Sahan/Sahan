import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import Icon from "@/components/icons/Icon";
import AutoRefresh from "@/components/admin/monitoring/AutoRefresh";
import DeleteProductButton from "@/components/admin/monitoring/DeleteProductButton";
import IncidentList from "@/components/admin/monitoring/IncidentList";
import MonitorForm from "@/components/admin/monitoring/MonitorForm";
import MonitorItem from "@/components/admin/monitoring/MonitorItem";
import { HealthBadge, ms, pct, ProductForm, summaryReset, uptimeTone } from "@/components/admin/monitoring/shared";
import { SitePreview } from "@/components/admin/monitoring/SitePreview";
import ActionForm, { SubmitButton } from "@/components/admin/ui/ActionForm";
import EmptyState from "@/components/admin/ui/EmptyState";
import FreshState from "@/components/admin/ui/FreshState";
import PageHeader from "@/components/admin/ui/PageHeader";
import { buttonVariants, cardClass } from "@/components/admin/ui/styles";
import { createMonitorAction, runChecksAction, updateProductAction } from "@/lib/actions/monitoring";
import { relativeTime } from "@/lib/admin/format";
import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { repos } from "@/lib/data";
import { previewUrl, productFigures, productHealth } from "@/lib/monitoring/summary";
import { getProductWithStats, listRecentIncidents, previewFrameable } from "@/lib/monitoring/view";
import { cn } from "@/lib/utils";
import PanelLoading from "@/app/admin/(panel)/loading";

export const metadata: Metadata = { title: "Product monitoring" };

const INCIDENT_HISTORY = 50;
// Read outside the component: a server render is one request, and this is its clock.
const clock = () => Date.now();

/** Each page's framing headers are read first, so a refusing site shows a clear note, not a blank frame. */
async function CheckedPreview({ pages }: { pages: Array<{ id: string; name: string; url: string }> }) {
  const checked = await Promise.all(pages.map(async (page) => ({ ...page, frameable: await previewFrameable(page.url) })));
  return <SitePreview pages={checked} />;
}

async function ProductPageContent({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("monitoring:read");
  const canWrite = hasPermission(user, "monitoring:write");
  const { id } = await params;
  const now = clock();
  const [product, incidents, works] = await Promise.all([
    getProductWithStats(id, new Date(now)),
    listRecentIncidents(INCIDENT_HISTORY, id),
    canWrite ? repos.projects.listForAdmin() : [],
  ]);
  if (!product) notFound();

  const figures = productFigures(product.monitors);
  const pages = product.monitors.flatMap((m) => {
    const url = previewUrl(m);
    return url ? [{ id: m.id, name: m.name, url }] : [];
  });
  const workOptions = works.map((work) => ({ id: work.id, title: work.title }));

  return (
    <div className="space-y-8">
      <AutoRefresh />
      <PageHeader
        back={{ href: "/admin/monitoring", label: "Monitoring" }}
        title={product.name}
        meta={<HealthBadge health={productHealth(product.monitors)} />}
        description={product.notes ?? undefined}
        actions={
          canWrite && product.monitors.length > 0 ? (
            <ActionForm action={runChecksAction} showMessage={true}>
              <input type="hidden" name="productId" value={product.id} />
              <SubmitButton variant="primary" pendingLabel="Checking...">
                Check all now
              </SubmitButton>
            </ActionForm>
          ) : undefined
        }
      />

      <dl className="flex flex-wrap gap-x-8 gap-y-3 text-sm">
        {[
          ["Monitors up", `${figures.up}/${figures.total}`, undefined],
          ["Uptime 24h (worst)", pct(figures.worstUptime24h), uptimeTone(figures.worstUptime24h)],
          ["Latency (avg)", ms(figures.meanLatencyMs), undefined],
          ["Open incidents", String(figures.openIncidents), figures.openIncidents > 0 ? "text-destructive" : undefined],
          ["Last check", figures.lastCheckedAt ? relativeTime(figures.lastCheckedAt, now) : "Never", undefined],
        ].map(([label, value, tone]) => (
          <div key={label} className="flex items-baseline gap-2">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className={cn("font-semibold tabular-nums", tone)}>{value}</dd>
          </div>
        ))}
      </dl>

      {product.livePreview && pages.length > 0 ? (
        <section aria-labelledby="preview-heading" className={cardClass}>
          <h2 id="preview-heading" className="mb-4 text-lg font-semibold tracking-tight">
            Live preview
          </h2>
          <Suspense fallback={<div className="admin-skeleton aspect-[16/10] w-full rounded-xl" />}>
            <CheckedPreview pages={pages} />
          </Suspense>
        </section>
      ) : null}

      <section aria-labelledby="monitors-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="monitors-heading" className="text-lg font-semibold tracking-tight">
            Monitors
          </h2>
        </div>
        {product.monitors.length === 0 ? (
          <EmptyState title="No Monitors yet" description="Add one to start checking." />
        ) : (
          <ul className="space-y-2">
            {product.monitors.map((monitor) => (
              <MonitorItem
                key={monitor.id}
                monitor={monitor}
                incidents={incidents.filter((incident) => incident.monitorId === monitor.id).slice(0, 5)}
                canWrite={canWrite}
                productId={product.id}
                now={now}
              />
            ))}
          </ul>
        )}
        {canWrite ? (
          <details className="group/add">
            <summary className={cn(buttonVariants.small, summaryReset, "w-fit group-open/add:bg-muted")}>
              <Icon lucideIconName="Plus" className="size-4" />
              Add monitor
            </summary>
            <div className={cn(cardClass, "mt-3")}>
              <MonitorForm productId={product.id} action={createMonitorAction} submitLabel="Add monitor" />
            </div>
          </details>
        ) : null}
      </section>

      <section aria-labelledby="history-heading" className={cardClass}>
        <h2 id="history-heading" className="text-lg font-semibold tracking-tight">
          Incident history
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">The last 50. Ongoing first, then the most recently resolved. Kept for 90 days.</p>
        <div className="mt-5">
          <IncidentList incidents={incidents} now={now} empty="No incidents in the last 90 days." />
        </div>
      </section>

      {canWrite ? (
        <section aria-labelledby="settings-heading" className={cn(cardClass, "space-y-4")}>
          <div>
            <h2 id="settings-heading" className="text-lg font-semibold tracking-tight">
              Product settings
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {product.slug}
              {product.workId ? " · linked to a Work" : ""}
            </p>
          </div>
          <div className="flex flex-wrap items-start gap-3">
            <details className="group/edit w-full">
              <summary className={cn(buttonVariants.small, summaryReset, "w-fit group-open/edit:bg-muted")}>Edit product</summary>
              <div className="mt-3 max-w-xl rounded-xl border border-border p-4 s640:p-5">
                <ProductForm action={updateProductAction} works={workOptions} product={product} submitLabel="Save product" />
              </div>
            </details>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
            <p className="text-sm text-muted-foreground">Deleting removes every Monitor, Check and Incident of this Product.</p>
            <DeleteProductButton id={product.id} name={product.name} />
          </div>
        </section>
      ) : null}
    </div>
  );
}

export default function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<PanelLoading variant="product" />}>
      <FreshState>
        <ProductPageContent params={params} />
      </FreshState>
    </Suspense>
  );
}
