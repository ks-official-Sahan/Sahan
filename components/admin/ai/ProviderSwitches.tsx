"use client";

import { useId, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { setProviderEnabledAction } from "@/lib/actions/ai-providers";
import { fieldCompactClass, linkClass } from "@/components/admin/ui/styles";
import { switchMessage } from "@/lib/ai/admin/providers-copy";
import { toast } from "@/lib/admin/toast";
import ProviderCredential, { type CredentialPanelProps } from "./ProviderCredential";
import { POLICY_EMPTY, POLICY_LABEL } from "./policy-copy";
import { usePolicyChange, type PolicyAnswer, type PolicyField } from "./use-policy-change";
import { useStepUp } from "./use-step-up";
import { confirmAction } from "@/components/admin/ui/ConfirmDialog";

// One switch per provider, and a developer's paid-use and prompt-training answers. A change asks first (the dialog names
// the provider and what changes), then runs through the MFA window. The saved
// version travels with each save; a stale one refreshes the page to the newer state.

export interface ProviderRow {
  id: string;
  label: string;
  /** Null when the provider has no paid or free answer to show (Voyage). */
  paid: boolean | null;
  on: boolean;
  /** Starts blocked: only a developer may switch it on (spec 5.4). */
  developerOnly: boolean;
  credential: CredentialPanelProps;
  /** Has its key. One without can still be switched off, so a key added later is not used at once. */
  configured: boolean;
  /** `state`: answers now, answers with a warning, or not used. The text says the same. */
  purposes: Array<{ label: string; text: string; state: "on" | "warning" | "off" }>;
  /** Paid use and prompt training, where they matter for this provider. `emptyNow`: what applies with no saved answer. */
  policies: Array<{ field: PolicyField; answer: PolicyAnswer; emptyNow: string }>;
  /** Purposes that would have no provider left if this one were switched off. */
  lastFor: string[];
}

const DOT = { on: "bg-success", warning: "bg-warning", off: "border border-input" } as const;

export default function ProviderSwitches({
  rows,
  version,
  canManage,
  stepUp,
}: {
  rows: ProviderRow[];
  version: number;
  canManage: boolean;
  stepUp: { factors: { totp: boolean; passkey: boolean }; secondsLeft: number };
}) {
  const router = useRouter();
  const step = useStepUp(stepUp);
  const policy = usePolicyChange(step, version);
  const [busy, setBusy] = useState<string | null>(null);
  // The switch waits for the refreshed page, so it never shows the old state as if it were final.
  const [refreshing, startRefresh] = useTransition();
  const [notice, setNotice] = useState<string | null>(null);
  const listId = useId();

  async function toggle(row: ProviderRow) {
    const enable = !row.on;
    const question = enable
      ? `Switch on ${row.label}? From the next request, chains may use it again.`
      : `Switch off ${row.label}? From the next request, no chain uses it.${row.lastFor.length ? ` ${row.lastFor.join(" and ")} would have no provider left, and requests would show as unavailable.` : ""}`;
    if (!(await confirmAction(question, enable ? "Switch on" : "Switch off", !enable))) return;

    setBusy(row.id);
    setNotice(null);
    try {
      const result = await step.run(() => setProviderEnabledAction({ providerId: row.id, enabled: enable, expectedVersion: version }));
      if (result.ok) {
        if (result.changed) toast.success(`${row.label} ${enable ? "is on" : "is off"}.`);
        startRefresh(() => router.refresh());
        return;
      }
      if (result.error === "step_up_cancelled") return;
      setNotice(switchMessage(result.error));
      if (result.error === "stale") startRefresh(() => router.refresh());
    } catch {
      setNotice(switchMessage("unexpected"));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <ul id={listId} className="divide-y divide-border">
        {rows.map((row) => {
          const id = `${listId}-${row.id}`;
          const blocked = row.developerOnly && !row.credential.canReveal;
          const disabled = !canManage || busy !== null || refreshing || policy.pending || blocked;
          return (
            <li key={row.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-3 px-4 py-4 s640:px-6 lg:grid-cols-[minmax(0,13rem)_minmax(0,1fr)_auto]">
              <div className="min-w-0">
                <p className="text-sm font-semibold">{row.label}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {[row.paid === null ? null : row.paid ? "Paid" : "Free", row.configured ? null : "Not configured", blocked && !row.on ? "Blocked until a developer allows it" : null].filter(Boolean).join(" · ")}
                </p>
                <Link href={`/admin/ai/providers/${row.id}`} className={`${linkClass} mt-1 inline-flex min-h-6 items-center text-xs`}>
                  {row.id === "voyage" ? "Strict limits" : "Models and limits"}
                  <span className="sr-only"> of {row.label}</span>
                </Link>
              </div>
              <label htmlFor={id} className="col-start-2 row-start-1 flex min-h-6 items-center gap-2.5 text-sm lg:col-start-3">
                <span className={`w-6 text-right ${row.on ? "font-medium" : "text-muted-foreground"}`}>{row.on ? "On" : "Off"}</span>
                {canManage ? (
                  <input
                    id={id}
                    type="checkbox"
                    role="switch"
                    checked={row.on}
                    disabled={disabled}
                    aria-busy={busy === row.id || undefined}
                    onChange={() => void toggle(row)}
                    aria-label={row.label}
                    className="admin-switch"
                  />
                ) : null}
              </label>
              <div className="col-span-2 min-w-0 space-y-3 lg:col-span-1 lg:col-start-2 lg:row-start-1">
                <dl className="flex flex-col gap-x-6 gap-y-1 text-sm s1280:flex-row s1280:flex-wrap">
                  {row.purposes.map((purpose) => (
                    <div key={purpose.label} className="flex min-w-0 items-baseline gap-2">
                      <dt className="flex w-16 shrink-0 items-baseline gap-2 text-muted-foreground s1280:w-auto">
                        <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${DOT[purpose.state]}`} />
                        {purpose.label}
                      </dt>
                      <dd className="min-w-0">{purpose.text}</dd>
                    </div>
                  ))}
                </dl>
                {row.policies.length > 0 ? (
                  <dl className="grid max-w-2xl grid-cols-1 gap-x-4 gap-y-3 text-sm s640:grid-cols-2">
                    {row.policies.map(({ field, answer, emptyNow }) => {
                      const empty = `${POLICY_EMPTY[field]} (${emptyNow})`;
                      return (
                        <div key={field} className="min-w-0 space-y-1">
                          <dt className="text-xs text-muted-foreground">{POLICY_LABEL[field]}</dt>
                          <dd>
                            {row.credential.canReveal ? (
                              <select
                                value={answer}
                                disabled={!canManage || busy !== null || refreshing || policy.pending}
                                onChange={(event) => void policy.change(row, field, event.target.value as PolicyAnswer)}
                                aria-label={`${POLICY_LABEL[field]} for ${row.label}`}
                                className={`${fieldCompactClass} w-full [@media(pointer:coarse)]:h-11`}
                              >
                                <option value="environment">{empty}</option>
                                <option value="allowed">Allowed</option>
                                <option value="blocked">Not allowed</option>
                              </select>
                            ) : answer === "environment" ? (
                              empty
                            ) : answer === "allowed" ? (
                              "Allowed"
                            ) : (
                              "Not allowed"
                            )}
                          </dd>
                        </div>
                      );
                    })}
                  </dl>
                ) : null}
                <details>
                  <summary className="admin-disclosure min-h-9 w-fit pr-2 text-sm [@media(pointer:coarse)]:min-h-11">Credential</summary>
                  <div className="max-w-2xl">
                    <ProviderCredential {...row.credential} stepUp={stepUp} />
                  </div>
                </details>
              </div>
            </li>
          );
        })}
      </ul>
      {notice ? (
        <p role="alert" className="px-4 pb-4 text-sm text-destructive s640:px-6">
          {notice}
        </p>
      ) : null}
      {policy.notice ? (
        <p role="alert" className="px-4 pb-4 text-sm text-destructive s640:px-6">
          {policy.notice}
        </p>
      ) : null}
      {step.notice ? (
        <p role="alert" className="px-4 pb-4 text-sm text-destructive s640:px-6">
          {step.notice}
        </p>
      ) : null}
      {step.dialog}
    </div>
  );
}
