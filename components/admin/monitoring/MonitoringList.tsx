import ActionForm, { ConfirmSubmitButton, Field, SubmitButton } from "@/components/admin/ui/ActionForm";
import EmptyState from "@/components/admin/ui/EmptyState";
import { badgeClass, badgeDangerClass, badgeSuccessClass, badgeWarningClass, buttonVariants, cardClass, fieldClass, textareaClass } from "@/components/admin/ui/styles";
import { createProductAction, deleteMonitorAction, deleteProductAction, runChecksAction, createMonitorAction, updateMonitorAction, updateProductAction } from "@/lib/actions/monitoring";
import type { MonitorRecord, MonitorStats, ProductWithMonitors } from "@/lib/data/monitoring";
import { formatDateTime } from "@/lib/admin/format";
import { cn } from "@/lib/utils";

import MonitorForm, { type MonitorDefaults } from "./MonitorForm";

type MonitorRow = MonitorRecord & MonitorStats;


const STATUS: Record<MonitorRecord["status"], { label: string; badge: string; dot: string }> = {
  UP: { label: "Up", badge: badgeSuccessClass, dot: "bg-success" },
  DOWN: { label: "Down", badge: badgeDangerClass, dot: "bg-destructive" },
  UNKNOWN: { label: "Unknown", badge: badgeWarningClass, dot: "bg-warning" },
};

const pct = (value: number | null) => (value === null ? "no data" : `${value.toFixed(2)}%`);
const ms = (value: number | null) => (value === null ? "no data" : `${Math.round(value)} ms`);

/** Inline SVG latency line for the last 24 hours. No chart library: one polyline, with a text summary for screen readers. */
function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return <span className="text-xs text-muted-foreground">not enough data</span>;
  const max = Math.max(...values, 1);
  const step = 120 / (values.length - 1);
  const points = values.map((v, i) => `${(i * step).toFixed(1)},${(28 - (v / max) * 26).toFixed(1)}`).join(" ");
  const min = Math.min(...values);
  return (
    <svg role="img" aria-label={`Latency, last 24 hours: ${Math.round(min)} to ${Math.round(max)} ms average per hour`} width="120" height="28" viewBox="0 0 120 28" className="text-foreground">
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

function Status({ status }: { status: MonitorRecord["status"] }) {
  const s = STATUS[status];
  return (
    <span className={s.badge}>
      <span aria-hidden="true" className={cn("size-2 rounded-full", s.dot)} />
      {s.label}
    </span>
  );
}

function monitorDefaults(m: MonitorRow): MonitorDefaults {
  return { id: m.id, kind: m.kind, name: m.name, enabled: m.enabled, config: m.config as Record<string, unknown> };
}

function MonitorItem({ monitor, canWrite, productId }: { monitor: MonitorRow; canWrite: boolean; productId: string }) {
  return (
    <li className="space-y-3 rounded-md border border-border p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium">
            {monitor.name} <span className={badgeClass}>{monitor.kind}</span>
            {!monitor.enabled ? <span className={cn(badgeClass, "ml-2")}>Disabled</span> : null}
          </p>
          <Status status={monitor.status} />
        </div>
        <Sparkline values={monitor.sparkline} />
      </div>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm s640:grid-cols-4">
        <div>
          <dt className="text-muted-foreground">Uptime 24h</dt>
          <dd>{pct(monitor.uptime24h)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Uptime 7d</dt>
          <dd>{pct(monitor.uptime7d)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Uptime 30d</dt>
          <dd>{pct(monitor.uptime30d)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Last latency</dt>
          <dd>{ms(monitor.latencyMs)}</dd>
        </div>
        <div className="col-span-2 s640:col-span-4">
          <dt className="text-muted-foreground">Last result</dt>
          <dd className="break-words">
            {monitor.lastMessage ?? "no checks yet"}{monitor.lastCheckedAt ? <span className="text-muted-foreground"> ({formatDateTime(monitor.lastCheckedAt)})</span> : null}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Open incidents</dt>
          <dd>{monitor.openIncidents}</dd>
        </div>
      </dl>
      {canWrite ? (
        <div className="flex flex-wrap items-start gap-3">
          <ActionForm action={runChecksAction} showMessage={true}>
            <input type="hidden" name="monitorId" value={monitor.id} />
            <SubmitButton variant="small" pendingLabel="Checking...">
              Check now
            </SubmitButton>
          </ActionForm>
          <details className="w-full">
            <summary className={cn(buttonVariants.small, "cursor-pointer")}>Edit {monitor.name}</summary>
            <div className="mt-3">
              <MonitorForm productId={productId} defaults={monitorDefaults(monitor)} action={updateMonitorAction} submitLabel="Save monitor" />
            </div>
          </details>
          <ActionForm action={deleteMonitorAction} removesItself>
            <input type="hidden" name="id" value={monitor.id} />
            <ConfirmSubmitButton variant="smallDanger" confirmMessage={`Delete the Monitor "${monitor.name}" and its history?`} pendingLabel="Deleting...">
              Delete
            </ConfirmSubmitButton>
          </ActionForm>
        </div>
      ) : null}
    </li>
  );
}

/** Page header actions: run every check (the one primary, only once there is something to run) and add a Product. */
export function MonitoringActions({
  products,
  works,
  canWrite,
}: {
  products: ProductWithMonitors[];
  works: Array<{ id: string; title: string }>;
  canWrite: boolean;
}) {
  if (!canWrite) return null;
  return (
    <>
      <ActionForm action={runChecksAction} showMessage={true}>
        <SubmitButton variant={products.length > 0 ? "primary" : "secondary"} pendingLabel="Running...">
          Run all checks
        </SubmitButton>
      </ActionForm>
    </>
  );
}

export function MonitoringList({
  products,
  works,
  canWrite,
}: {
  products: ProductWithMonitors[];
  works: Array<{ id: string; title: string }>;
  canWrite: boolean;
}) {
  return (
    <div className="space-y-6">
      {canWrite ? (
        // Opens in the page flow: a floating panel here covered the product cards below it.
        <details>
          <summary className={cn(buttonVariants.small, "cursor-pointer")}>New product</summary>
          <div className={cn(cardClass, "mt-3 max-w-xl")}>
            <ProductForm action={createProductAction} works={works} submitLabel="Create product" />
          </div>
        </details>
      ) : null}
      {products.length === 0 ? <EmptyState title="No Products yet" description="Add a Product, then give it Monitors." /> : null}

      {products.map((product) => (
        <section key={product.id} aria-labelledby={`product-${product.id}`} className={cn(cardClass, "space-y-4")}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 id={`product-${product.id}`} className="text-lg font-semibold">
                {product.name}
              </h2>
              <p className="text-xs text-muted-foreground">
                {product.slug}
                {product.workId ? ` · linked to a Work` : ""}
              </p>
              {product.notes ? <p className="mt-1 text-sm text-muted-foreground">{product.notes}</p> : null}
            </div>
            {canWrite ? (
              <div className="flex flex-wrap gap-2">
                <details>
                  <summary className={cn(buttonVariants.small, "cursor-pointer")}>Edit product</summary>
                  <div className="mt-3 w-[min(100vw-3rem,28rem)]">
                    <ProductForm action={updateProductAction} works={works} product={product} submitLabel="Save product" />
                  </div>
                </details>
                <ActionForm action={deleteProductAction} removesItself>
                  <input type="hidden" name="id" value={product.id} />
                  <ConfirmSubmitButton variant="smallDanger" confirmMessage={`Delete "${product.name}" and all its Monitors and history?`} pendingLabel="Deleting...">
                    Delete product
                  </ConfirmSubmitButton>
                </ActionForm>
              </div>
            ) : null}
          </div>

          {product.monitors.length === 0 ? (
            <p className="text-sm text-muted-foreground">No Monitors yet.</p>
          ) : (
            <ul className="space-y-3">
              {product.monitors.map((monitor) => (
                <MonitorItem key={monitor.id} monitor={monitor} canWrite={canWrite} productId={product.id} />
              ))}
            </ul>
          )}

          {canWrite ? (
            <details>
              <summary className={cn(buttonVariants.small, "cursor-pointer")}>Add monitor</summary>
              <div className="mt-3">
                <MonitorForm productId={product.id} action={createMonitorAction} submitLabel="Add monitor" />
              </div>
            </details>
          ) : null}
        </section>
      ))}
    </div>
  );
}

function ProductForm({
  action,
  works,
  product,
  submitLabel,
}: {
  action: typeof createProductAction;
  works: Array<{ id: string; title: string }>;
  product?: ProductWithMonitors;
  submitLabel: string;
}) {
  const workIdKey = `work-${product?.id ?? "new"}`;
  return (
    <ActionForm action={action} className="grid gap-4" closeOnSuccess>
      {product ? <input type="hidden" name="id" value={product.id} /> : null}
      <Field label="Name" name="name" defaultValue={product?.name ?? ""} maxLength={100} required />
      <Field
        label="Slug"
        name="slug"
        defaultValue={product?.slug ?? ""}
        hint={product ? "Lowercase letters, numbers and hyphens. Leave empty to keep the current one." : "Lowercase letters, numbers and hyphens. Leave empty to make one from the name."}
      />
      <div>
        <label htmlFor={workIdKey} className="text-sm font-medium">
          Linked Work (optional)
        </label>
        <select id={workIdKey} name="workId" defaultValue={product?.workId ?? ""} className={cn(fieldClass, "mt-1.5")}>
          <option value="">None</option>
          {works.map((work) => (
            <option key={work.id} value={work.id}>
              {work.title}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor={`notes-${product?.id ?? "new"}`} className="text-sm font-medium">
          Notes (optional)
        </label>
        <textarea id={`notes-${product?.id ?? "new"}`} name="notes" defaultValue={product?.notes ?? ""} className={cn(textareaClass, "mt-1.5")} maxLength={2000} />
      </div>
      <div>
        <SubmitButton variant="secondary" pendingLabel="Saving...">{submitLabel}</SubmitButton>
      </div>
    </ActionForm>
  );
}
