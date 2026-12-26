"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";

import { setModelLimitsAction, setProviderLimitsAction } from "@/lib/actions/ai-limits";
import { toast } from "@/lib/admin/toast";
import type { LimitSet, Metric, Period } from "@sahan-sac/ai-core/limits";
import type { UsedSoFar } from "@/lib/ai/limits-usage";
import { formatMicros } from "@/lib/ai/activity/model";
import { buttonVariants, fieldCompactClass, tdClass, thClass } from "@/components/admin/ui/styles";
import { useStepUp } from "./use-step-up";
import { confirmAction } from "@/components/admin/ui/ConfirmDialog";

// Usage limits (ticket #142). A provider's limit needs a developer and the MFA window;
// a model's limit needs a confirmation. "Used" is what the log shows for today and for
// this month (UTC). A cost limit is unavailable while a price is unknown.

export type Used = UsedSoFar;

const METRIC_LABEL: Record<Metric, string> = { requests: "Requests", tokens: "Tokens", cost: "Estimated cost, $" };
const PERIOD_LABEL: Record<Period, string> = { daily: "Daily", monthly: "Monthly" };
const ERRORS: Record<string, string> = {
  invalid: "Enter a whole number above 0 for requests and tokens, and a dollar amount above 0 for cost.",
  cost_needs_price: "A cost limit needs a known price for every model it covers. Use a token limit instead.",
  above_provider: "A model limit cannot be above its provider's limit.",
  invalid_model: "That model id is not allowed.",
  unknown_provider: "That provider is not known.",
  stale: "Someone else changed this. Review their change first.",
  unreadable: "The saved AI setup could not be read, so nothing was changed.",
  not_allowed: "You do not have permission to do that.",
  unexpected: "Something went wrong. Please try again.",
};

/** The text of a saved limit, for the model table. */
function limitSummary(set: LimitSet): string {
  const parts: string[] = [];
  for (const period of ["daily", "monthly"] as const) {
    for (const metric of ["requests", "tokens", "cost"] as const) {
      const value = set[period]?.[metric];
      if (value !== undefined) parts.push(`${PERIOD_LABEL[period]} ${metric === "cost" ? formatMicros(value) : value.toLocaleString("en-US")} ${metric}`);
    }
  }
  return parts.length ? parts.join(", ") : "No limit";
}

function usedText(metric: Metric, value: number | null): string {
  if (value === null) return "Unknown";
  return metric === "cost" ? formatMicros(value) : value.toLocaleString("en-US");
}

type Draft = Record<Period, Record<Metric, string>>;

function draftOf(set: LimitSet): Draft {
  const text = (period: Period, metric: Metric) => {
    const value = set[period]?.[metric];
    if (value === undefined) return "";
    return metric === "cost" ? String(value / 1_000_000) : String(value);
  };
  return {
    daily: { requests: text("daily", "requests"), tokens: text("daily", "tokens"), cost: text("daily", "cost") },
    monthly: { requests: text("monthly", "requests"), tokens: text("monthly", "tokens"), cost: text("monthly", "cost") },
  };
}

/** A set from the typed values, or null when a value is not valid. Cost is entered in dollars, stored in micro-dollars. */
function setFrom(draft: Draft): LimitSet | null {
  const set: LimitSet = {};
  for (const period of ["daily", "monthly"] as const) {
    const values: Partial<Record<Metric, number>> = {};
    for (const metric of ["requests", "tokens", "cost"] as const) {
      const raw = draft[period][metric].trim();
      if (raw === "") continue;
      const number = Number(raw);
      if (!Number.isFinite(number) || number <= 0) return null;
      if (metric === "cost") {
        const micros = Math.round(number * 1_000_000);
        if (micros < 1) return null;
        values.cost = micros;
      } else {
        if (!Number.isInteger(number)) return null;
        values[metric] = number;
      }
    }
    if (Object.keys(values).length > 0) set[period] = values;
  }
  return set;
}

/** The six fields: each limit is labelled, shows what is used beside it, and a cost field is disabled without a price. */
function LimitFields({
  idPrefix,
  draft,
  onChange,
  used,
  costAvailable,
  cap,
  disabled,
}: {
  idPrefix: string;
  draft: Draft;
  onChange: (next: Draft) => void;
  used: Used | null;
  costAvailable: boolean;
  cap?: LimitSet;
  disabled: boolean;
}) {
  return (
    <div className="grid gap-4 s640:grid-cols-2">
      {(["daily", "monthly"] as const).map((period) => (
        <fieldset key={period} className="space-y-3">
          <legend className="text-sm font-semibold">{PERIOD_LABEL[period]} limit</legend>
          {(["requests", "tokens", "cost"] as const).map((metric) => {
            const inputId = `${idPrefix}-${period}-${metric}`;
            const hintId = `${inputId}-hint`;
            const isCost = metric === "cost";
            const unavailable = isCost && !costAvailable;
            const capValue = cap?.[period]?.[metric];
            return (
              <div key={metric} className="space-y-1">
                <label htmlFor={inputId} className="block text-xs font-semibold">
                  {METRIC_LABEL[metric]}
                </label>
                <input
                  id={inputId}
                  type="number"
                  inputMode="decimal"
                  min={isCost ? 0.000001 : 1}
                  step={isCost ? "0.000001" : 1}
                  value={draft[period][metric]}
                  disabled={disabled || unavailable}
                  aria-describedby={hintId}
                  onChange={(event) => onChange({ ...draft, [period]: { ...draft[period], [metric]: event.target.value } })}
                  className={`${fieldCompactClass} w-full min-w-0`}
                />
                <p id={hintId} className="text-xs text-muted-foreground">
                  {unavailable
                    ? "Unavailable: a price is unknown for a model this provider covers. Use a token limit instead."
                    : used
                      ? `Used ${period === "daily" ? "today" : "this month"}: ${usedText(metric, used[period][metric])}.`
                      : "No usage read."}
                  {capValue !== undefined ? ` Provider limit: ${usedText(metric, capValue)}.` : ""}
                </p>
              </div>
            );
          })}
        </fieldset>
      ))}
    </div>
  );
}

export function ProviderLimits({
  providerId,
  label,
  limits,
  used,
  costAvailable,
  version,
  canEdit,
  stepUp,
}: {
  providerId: string;
  label: string;
  limits: LimitSet;
  used: Used | null;
  costAvailable: boolean;
  version: number;
  canEdit: boolean;
  stepUp: { factors: { totp: boolean; passkey: boolean }; secondsLeft: number };
}) {
  const router = useRouter();
  const step = useStepUp(stepUp);
  const idPrefix = useId();
  const [draft, setDraft] = useState<Draft>(() => draftOf(limits));
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    const next = setFrom(draft);
    if (!next) return setNotice(ERRORS.invalid);
    const removing = Object.keys(next).length === 0;
    if (!(await confirmAction(`Change the usage limits of ${label}? ${removing ? "All limits for this provider are removed." : "Requests already running may go over a limit slightly."}`, "Save limits"))) return;
    setBusy(true);
    setNotice(null);
    try {
      const result = await step.run(() => setProviderLimitsAction({ providerId, limits: next, expectedVersion: version }));
      if (result.ok) {
        if (result.changed) toast.success(`Limits saved for ${label}.`);
        router.refresh();
        return;
      }
      if (result.error === "step_up_cancelled") return;
      setNotice(ERRORS[result.error] ?? ERRORS.unexpected);
      if (result.error === "stale") router.refresh();
    } catch {
      setNotice(ERRORS.unexpected);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <form
        id={`${idPrefix}-form`}
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <LimitFields idPrefix={idPrefix} draft={draft} onChange={setDraft} used={used} costAvailable={costAvailable} disabled={!canEdit || busy || step.busy} />
        {canEdit ? (
          <button type="submit" className={buttonVariants.small} disabled={busy || step.busy}>
            Save limits
          </button>
        ) : (
          <p className="text-xs text-muted-foreground">Only a developer can change provider limits.</p>
        )}
        <p role="status" className="text-xs text-muted-foreground">
          {notice}
        </p>
        {step.notice ? (
          <p role="alert" className="text-sm text-destructive">
            {step.notice}
          </p>
        ) : null}
      </form>
      {/* Outside the form: the dialog holds a form of its own. */}
      {step.dialog}
    </>
  );
}

export interface ModelLimitRow {
  id: string;
  label: string;
  limits: LimitSet;
  used: Used | null;
  costAvailable: boolean;
  /** The provider's own limits: a model's limit cannot be above these. */
  cap: LimitSet;
}

export function ModelLimits({ providerId, rows, version, canEdit }: { providerId: string; rows: ModelLimitRow[]; version: number; canEdit: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const idPrefix = useId();

  async function save(row: ModelLimitRow) {
    if (!draft) return;
    const next = setFrom(draft);
    if (!next) return setNotice(ERRORS.invalid);
    if (!(await confirmAction(`Change the limits of ${row.label} (${row.id})? ${Object.keys(next).length === 0 ? "Its limits are removed." : "Its limit cannot go above the provider's."} Requests already running may go over slightly.`, "Save limits"))) return;
    setBusy(true);
    setNotice(null);
    try {
      const result = await setModelLimitsAction({ providerId, model: row.id, limits: next, expectedVersion: version });
      if (result.ok) {
        if (result.changed) toast.success(`Limits saved for ${row.label}.`);
        setEditing(null);
        router.refresh();
        return;
      }
      setNotice(ERRORS[result.error] ?? ERRORS.unexpected);
      if (result.error === "stale") router.refresh();
    } catch {
      setNotice(ERRORS.unexpected);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="relative -mx-3 overflow-x-auto overscroll-x-contain">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Usage limits of each model of this provider</caption>
          <thead>
            <tr className="border-b border-border">
              <th scope="col" className={thClass}>Model</th>
              <th scope="col" className={thClass}>Limits</th>
              {canEdit ? <th scope="col" className={thClass}><span className="sr-only">Actions</span></th> : null}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((row) => (
              <tr key={row.id}>
                {editing === row.id && draft ? (
                  // One cell across the row, so the fields have room on a phone too.
                  <td colSpan={3} className={`${tdClass} space-y-4`}>
                    <div className="font-semibold">{row.label}</div>
                    {row.id === row.label ? null : <div className="break-all font-mono text-xs text-muted-foreground">{row.id}</div>}
                    <form
                      id={`${idPrefix}-${row.id}`}
                      className="space-y-4"
                      onSubmit={(event) => {
                        event.preventDefault();
                        void save(row);
                      }}
                    >
                      <LimitFields idPrefix={`${idPrefix}-${row.id}`} draft={draft} onChange={setDraft} used={row.used} costAvailable={row.costAvailable} cap={row.cap} disabled={busy} />
                      <div className="flex flex-wrap gap-2">
                        <button type="submit" className={buttonVariants.small} disabled={busy}>
                          Save limits
                        </button>
                        <button type="button" className={buttonVariants.small} onClick={() => setEditing(null)} disabled={busy}>
                          Cancel
                        </button>
                      </div>
                    </form>
                  </td>
                ) : (
                  <>
                    <td className={tdClass}>
                      <div className="font-semibold">{row.label}</div>
                      {row.id === row.label ? null : <div className="break-all font-mono text-xs text-muted-foreground">{row.id}</div>}
                    </td>
                    <td className={tdClass}>{limitSummary(row.limits)}</td>
                    {canEdit ? (
                      <td className={`${tdClass} text-right`}>
                        <button
                          type="button"
                          className={buttonVariants.small}
                          onClick={() => {
                            setEditing(row.id);
                            setDraft(draftOf(row.limits));
                            setNotice(null);
                          }}
                          disabled={busy}
                        >
                          Edit<span className="sr-only"> limits for {row.label}</span>
                        </button>
                      </td>
                    ) : null}
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">No models are recorded for this provider.</p> : null}
      <p role="status" className="text-xs text-muted-foreground">
        {notice}
      </p>
    </div>
  );
}
