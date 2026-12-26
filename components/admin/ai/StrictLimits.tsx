"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";

import { setStrictLimitsAction } from "@/lib/actions/ai-strict-limits";
import { toast } from "@/lib/admin/toast";
import { CLOUDFLARE_DEFAULT_DAILY_NEURONS, CLOUDFLARE_FREE_NEURONS, type StrictLimits as Limits, type StrictKind } from "@sahan-sac/ai-core/strict-limits";
import { buttonVariants, fieldCompactClass } from "@/components/admin/ui/styles";
import { useStepUp } from "./use-step-up";
import { confirmAction } from "@/components/admin/ui/ConfirmDialog";

// Strict limits (ticket #152). A developer saves them after the MFA window and a confirmation; others
// read them. Used counts start when a strict limit is first set, and say so on the screen.

export type StrictUsed = Partial<Record<StrictKind, { requests: number; tokens: number }>> & { neurons?: number };

const KINDS: readonly StrictKind[] = ["minute", "day", "month", "total"];
const KIND_LABEL: Record<StrictKind, string> = { minute: "Per minute", day: "Per day (UTC)", month: "Per month (UTC)", total: "All time" };
const ERRORS: Record<string, string> = {
  invalid: "Enter a whole number above 0 for requests and tokens, and a whole number of 0 or more for tokens used elsewhere.",
  total_required: "Voyage needs an all-time token limit. It cannot be removed.",
  above_allowance: "The all-time limit cannot be above Voyage's free allowance of 200,000,000 tokens.",
  unknown_provider: "That provider is not known.",
  stale: "Someone else changed this. Review their change first.",
  unreadable: "The saved AI setup could not be read, so nothing was changed.",
  not_allowed: "You do not have permission to do that.",
  step_up_needed: "Unlock changes first.",
  session_ended: "Your session ended. Sign in again.",
  unexpected: "Something went wrong. Please try again.",
};

type Draft = Record<StrictKind, { requests: string; tokens: string }> & { usedElsewhere: string; dailyNeurons: string };

function draftOf(limits: Limits | null): Draft {
  const text = (value: number | undefined) => (value === undefined ? "" : String(value));
  const draft = { usedElsewhere: text(limits?.usedElsewhere), dailyNeurons: text(limits?.dailyNeurons) } as Draft;
  for (const kind of KINDS) draft[kind] = { requests: text(limits?.[kind]?.requests), tokens: text(limits?.[kind]?.tokens) };
  return draft;
}

/** Limits from the typed values, or null when a value is not a whole number above 0 (usedElsewhere may be 0). */
function limitsFrom(draft: Draft): Limits | null {
  const out: Limits = {};
  const whole = (raw: string, min: number) => {
    const value = raw.trim();
    if (value === "") return undefined;
    const number = Number(value);
    return Number.isInteger(number) && number >= min ? number : null;
  };
  for (const kind of KINDS) {
    const pair: { requests?: number; tokens?: number } = {};
    for (const metric of ["requests", "tokens"] as const) {
      const value = whole(draft[kind][metric], 1);
      if (value === null) return null;
      if (value !== undefined) pair[metric] = value;
    }
    if (Object.keys(pair).length > 0) out[kind] = pair;
  }
  const elsewhere = whole(draft.usedElsewhere, 0);
  if (elsewhere === null) return null;
  if (elsewhere !== undefined) out.usedElsewhere = elsewhere;
  const neurons = whole(draft.dailyNeurons, 1);
  if (neurons === null) return null;
  if (neurons !== undefined) out.dailyNeurons = neurons;
  return out;
}

function count(value: number | null | undefined): string {
  return value === null || value === undefined ? "none" : value.toLocaleString("en-US");
}

export function StrictLimitsForm({
  providerId,
  label,
  limits,
  used,
  version,
  canEdit,
  stepUp,
  voyage,
}: {
  providerId: string;
  label: string;
  limits: Limits | null;
  used: StrictUsed | null;
  version: number;
  canEdit: boolean;
  stepUp: { factors: { totp: boolean; passkey: boolean }; secondsLeft: number };
  /** Voyage's total is required and within its allowance; the default applies while none is saved. */
  voyage: boolean;
}) {
  const router = useRouter();
  const step = useStepUp(stepUp);
  const idPrefix = useId();
  const neurons = providerId === "cloudflare";
  const [draft, setDraft] = useState<Draft>(() => draftOf(limits));
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    const next = limitsFrom(draft);
    if (!next) return setNotice(ERRORS.invalid);
    if (!(await confirmAction(`Change the strict limits of ${label}? A request that would pass a limit is not sent.`, "Save limits"))) return;
    setBusy(true);
    setNotice(null);
    try {
      const result = await step.run(() => setStrictLimitsAction({ providerId, limits: next, expectedVersion: version }));
      if (result.ok) {
        if (result.changed) toast.success(`Strict limits saved for ${label}.`);
        router.refresh();
        return;
      }
      if (result.error === "step_up_cancelled") return;
      setNotice(
        result.error === "above_allowance" && neurons
          ? `Enter ${CLOUDFLARE_FREE_NEURONS.toLocaleString("en-US")} neurons or fewer: Cloudflare bills use above that.`
          : (ERRORS[result.error] ?? ERRORS.unexpected),
      );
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
        <p className="text-sm">These limits stop requests before they are sent.</p>
        <p className="text-xs text-muted-foreground">Counters start when a strict limit is first set. A backup restore never lowers them.</p>
        {voyage ? <p className="text-xs text-muted-foreground">Until a total is saved, Voyage stops at 180,000,000 tokens (90% of its 200,000,000 free tokens) and does not restart.</p> : null}
        {neurons ? (
          <div className="space-y-1">
            <label htmlFor={`${idPrefix}-neurons`} className="block text-sm font-semibold">
              Neurons per day (UTC)
            </label>
            <input
              id={`${idPrefix}-neurons`}
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              placeholder={String(CLOUDFLARE_DEFAULT_DAILY_NEURONS)}
              value={draft.dailyNeurons}
              disabled={!canEdit || busy || step.busy}
              aria-describedby={`${idPrefix}-neurons-hint`}
              onChange={(event) => setDraft({ ...draft, dailyNeurons: event.target.value })}
              className={`${fieldCompactClass} w-full min-w-0 s640:max-w-xs`}
            />
            <p id={`${idPrefix}-neurons-hint`} className="max-w-[70ch] text-xs text-muted-foreground">
              Used today: {used?.neurons === undefined ? "unknown" : count(used.neurons)} of {count(limits?.dailyNeurons ?? CLOUDFLARE_DEFAULT_DAILY_NEURONS)}. Cloudflare gives {count(CLOUDFLARE_FREE_NEURONS)} neurons a day free and bills more
              on a Workers Paid plan. Empty means {count(CLOUDFLARE_DEFAULT_DAILY_NEURONS)}. Other apps on the same Cloudflare account are not counted here.
            </p>
          </div>
        ) : null}
        <div className="grid gap-4 s640:grid-cols-2">
          {KINDS.map((kind) => {
            const usedNow = used?.[kind];
            return (
              <fieldset key={kind} className="space-y-2">
                <legend className="text-sm font-semibold">{KIND_LABEL[kind]}</legend>
                {(["requests", "tokens"] as const).map((metric) => {
                  const inputId = `${idPrefix}-${kind}-${metric}`;
                  return (
                    <div key={metric} className="space-y-1">
                      <label htmlFor={inputId} className="block text-xs font-semibold">
                        {metric === "requests" ? "Requests" : "Tokens"}
                      </label>
                      <input
                        id={inputId}
                        type="number"
                        inputMode="numeric"
                        min={1}
                        step={1}
                        value={draft[kind][metric]}
                        disabled={!canEdit || busy || step.busy}
                        aria-describedby={`${inputId}-hint`}
                        onChange={(event) => setDraft({ ...draft, [kind]: { ...draft[kind], [metric]: event.target.value } })}
                        className={`${fieldCompactClass} w-full min-w-0`}
                      />
                      <p id={`${inputId}-hint`} className="text-xs text-muted-foreground">
                        Used: {usedNow ? count(usedNow[metric]) : "none"}
                      </p>
                    </div>
                  );
                })}
              </fieldset>
            );
          })}
        </div>
        <div className="space-y-1">
          <label htmlFor={`${idPrefix}-elsewhere`} className="block text-xs font-semibold">
            Tokens already used elsewhere on this account
          </label>
          <input
            id={`${idPrefix}-elsewhere`}
            type="number"
            inputMode="numeric"
            min={0}
            step={1}
            value={draft.usedElsewhere}
            disabled={!canEdit || busy || step.busy}
            aria-describedby={`${idPrefix}-elsewhere-hint`}
            onChange={(event) => setDraft({ ...draft, usedElsewhere: event.target.value })}
            className={`${fieldCompactClass} w-full min-w-0`}
          />
          <p id={`${idPrefix}-elsewhere-hint`} className="text-xs text-muted-foreground">
            Counts towards the all-time limit only. Enter 0 if nothing was used before this app.
          </p>
        </div>
        {canEdit ? (
          <button type="submit" className={buttonVariants.small} disabled={busy || step.busy}>
            Save strict limits
          </button>
        ) : (
          <p className="text-xs text-muted-foreground">Only a developer can change strict limits.</p>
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
