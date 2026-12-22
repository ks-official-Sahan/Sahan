"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { setProviderEnabledAction } from "@/lib/actions/ai-providers";
import { switchMessage } from "@/lib/ai/admin/providers-copy";
import { toast } from "@/lib/admin/toast";
import ProviderCredential, { type CredentialPanelProps } from "./ProviderCredential";
import { useStepUp } from "./use-step-up";

// One switch per provider. Turning one off or on asks first (window.confirm names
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
  purposes: Array<{ label: string; text: string }>;
  /** Purposes that would have no provider left if this one were switched off. */
  lastFor: string[];
}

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
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const listId = useId();

  async function toggle(row: ProviderRow) {
    const enable = !row.on;
    const question = enable
      ? `Switch on ${row.label}? From the next request, chains may use it again.`
      : `Switch off ${row.label}? From the next request, no chain uses it.${row.lastFor.length ? ` ${row.lastFor.join(" and ")} would have no provider left, and requests would show as unavailable.` : ""}`;
    if (!window.confirm(question)) return;

    setBusy(row.id);
    setNotice(null);
    try {
      const result = await step.run(() => setProviderEnabledAction({ providerId: row.id, enabled: enable, expectedVersion: version }));
      if (result.ok) {
        if (result.changed) toast.success(`${row.label} ${enable ? "is on" : "is off"}.`);
        router.refresh();
        return;
      }
      if (result.error === "step_up_cancelled") return;
      setNotice(switchMessage(result.error));
      if (result.error === "stale") router.refresh();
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
          const disabled = !canManage || busy !== null || step.busy || blocked;
          return (
            <li key={row.id} className="flex flex-col gap-3 py-4 s640:flex-row s640:items-start s640:justify-between">
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-semibold">
                  {row.id === "voyage" ? (
                    <Link href="/admin/ai/providers/voyage" className="underline underline-offset-4">
                      {row.label}
                    </Link>
                  ) : (
                    row.label
                  )}
                  {row.paid === null ? null : <span className="font-normal text-muted-foreground"> · {row.paid ? "Paid" : "Free"}</span>}
                </p>
                <p className="text-sm text-muted-foreground">
                  {row.on ? "On" : "Off"}
                  {row.configured ? "" : " · Not configured"}
                  {blocked && !row.on ? " · Blocked until a developer allows it" : ""}
                </p>
                <ul className="space-y-0.5 text-xs text-muted-foreground">
                  {row.purposes.map((purpose) => (
                    <li key={purpose.label}>
                      {purpose.label}: {purpose.text}
                    </li>
                  ))}
                </ul>
              </div>
              {canManage ? (
                <label htmlFor={id} className="flex min-h-6 shrink-0 cursor-pointer items-center gap-2 text-sm">
                  <input
                    id={id}
                    type="checkbox"
                    role="switch"
                    checked={row.on}
                    disabled={disabled}
                    onChange={() => void toggle(row)}
                    aria-label={row.label}
                    className="size-6 cursor-pointer accent-primary disabled:cursor-default"
                  />
                  <span>{row.on ? "On" : "Off"}</span>
                </label>
              ) : null}
              <details className="w-full basis-full">
                <summary className="cursor-pointer text-sm font-medium">Credential</summary>
                <ProviderCredential {...row.credential} stepUp={stepUp} />
              </details>
            </li>
          );
        })}
      </ul>
      {notice ? (
        <p role="alert" className="text-sm text-destructive">
          {notice}
        </p>
      ) : null}
      {step.notice ? (
        <p role="alert" className="text-sm text-destructive">
          {step.notice}
        </p>
      ) : null}
      {step.dialog}
    </div>
  );
}
