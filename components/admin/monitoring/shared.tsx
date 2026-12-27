import ActionForm, { Field, SubmitButton } from "@/components/admin/ui/ActionForm";
import { badgeDangerClass, badgeSuccessClass, badgeWarningClass, fieldClass, textareaClass } from "@/components/admin/ui/styles";
import type { createProductAction } from "@/lib/actions/monitoring";
import type { ActionState } from "@/lib/actions/state";
import type { MonitorRecord, MonitorStats, ProductRecord } from "@/lib/data/monitoring";
import type { Health } from "@/lib/monitoring/summary";
import { cn } from "@/lib/utils";

export type MonitorRow = MonitorRecord & MonitorStats;
export type Status = MonitorRecord["status"];

export const STATUS: Record<Status, { label: string; badge: string; dot: string }> = {
  UP: { label: "Up", badge: badgeSuccessClass, dot: "bg-success" },
  DOWN: { label: "Down", badge: badgeDangerClass, dot: "bg-destructive" },
  UNKNOWN: { label: "Unknown", badge: badgeWarningClass, dot: "bg-warning" },
};

export const pct = (value: number | null) => (value === null ? "No data" : `${value.toFixed(2)}%`);
export const ms = (value: number | null) => (value === null ? "No data" : `${Math.round(value).toLocaleString("en")} ms`);
/** Colour backs the number, never replaces it: amber under 99%, red under 95%. */
export const uptimeTone = (value: number | null) => (value === null ? "text-muted-foreground" : value < 95 ? "text-destructive" : value < 99 ? "text-warning" : "");
/** Summary toggles share one look: no native marker, a ring on keyboard focus. */
export const summaryReset = "cursor-pointer list-none [&::-webkit-details-marker]:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40";

export function StatusBadge({ status }: { status: Status }) {
  const s = STATUS[status];
  return (
    <span className={s.badge}>
      <span aria-hidden="true" className={cn("size-2 rounded-full", s.dot)} />
      {s.label}
    </span>
  );
}

/** A Product's roll-up badge: the worst status wins, in words and colour. */
export function HealthBadge({ health }: { health: Health }) {
  switch (health.state) {
    case "down":
      return <span className={badgeDangerClass}><span aria-hidden="true" className="size-2 rounded-full bg-destructive" />{health.count} down</span>;
    case "unknown":
      return <span className={badgeWarningClass}><span aria-hidden="true" className="size-2 rounded-full bg-warning" />{health.count} unknown</span>;
    case "up":
      return <span className={badgeSuccessClass}><span aria-hidden="true" className="size-2 rounded-full bg-success" />All up</span>;
    case "empty":
      return null;
  }
}

/** Latency line for the last 24 hours. Decorative: the same range is always given as text nearby. */
/** Hourly latency buckets as text: "No data", one value, or the min–max range. */
export function latencyRangeText(values: number[]): string {
  if (values.length === 0) return "No data";
  const low = Math.min(...values);
  const high = Math.max(...values);
  return low === high ? ms(low) : `${low.toLocaleString("en")}–${ms(high)}`;
}

/** Decorative unless `label` is given: callers without the same figures in text nearby pass one. */
export function Sparkline({ values, className, label }: { values: number[]; className?: string; label?: string }) {
  if (values.length < 2) return null;
  const max = Math.max(...values, 1);
  const step = 120 / (values.length - 1);
  const points = values.map((v, i) => `${(i * step).toFixed(1)},${(26 - (v / max) * 22).toFixed(1)}`).join(" ");
  return (
    <svg {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })} viewBox="0 0 120 28" preserveAspectRatio="none" className={cn("h-7 w-28 text-foreground/60", className)}>
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function ProductForm({
  action,
  works,
  product,
  submitLabel,
  onResult,
}: {
  action: typeof createProductAction;
  works: Array<{ id: string; title: string }>;
  product?: ProductRecord;
  submitLabel: string;
  onResult?: (state: ActionState) => void;
}) {
  const workIdKey = `work-${product?.id ?? "new"}`;
  return (
    <ActionForm action={action} className="grid gap-4" closeOnSuccess onResult={onResult}>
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
