"use client";

import TypedConfirm from "@/components/admin/ui/TypedConfirm";
import { badgeClass, badgeDangerClass, badgeSuccessClass, badgeWarningClass, buttonVariants, cardClass, quietButtonClass } from "@/components/admin/ui/styles";
import { removeMediaAccountAction, setMediaAccountLimitsAction, testMediaAccountAction } from "@/lib/actions/media-accounts";
import { measureMediaAccountAction } from "@/lib/actions/media-usage";
import { formatDateTime } from "@/lib/admin/format";
import type { AccountView } from "@/lib/media/accounts/core";
import type { AccountUsage } from "@/lib/media/usage/view";
import { cn } from "@/lib/utils";

import { SERVICES, serviceOf, stepText } from "./account-copy";
import type { Act } from "./MediaAccounts";
import StorageFigures from "./StorageFigures";

const MEASURED = {
  measured: "Measured.",
  partial: "This bucket is large, so measuring is not finished. Measure again to go on, or wait for the daily run.",
  failed: "The service gave no new figures. The reason is shown with the storage.",
  superseded: "Not recorded: another measurement or a change came first.",
  "not-found": "This account no longer exists. Reload the page.",
} as const;

export interface AccountCardProps {
  account: AccountView;
  usage: AccountUsage | undefined;
  canReveal: boolean;
  keyMissing: boolean;
  /** The saved credentials open with neither key. */
  unreadable: boolean;
  busy: boolean;
  /** The one revealed value, when it is this account's. */
  revealed: { field: string; value: string } | null;
  onReveal: (field: string, label: string) => void;
  onHide: () => void;
  onEdit: () => void;
  onEmpty: () => void;
  onRemoved: (text: string) => void;
  act: Act;
  say: (text: string, bad?: boolean) => void;
}

export default function AccountCard({ account, usage, canReveal, keyMissing, unreadable, busy, revealed, onReveal, onHide, onEdit, onEmpty, onRemoved, act, say }: AccountCardProps) {
  const { id, name, provider, settings, readOnly, testPassed, testedAt, testFailedStep, secrets } = account;
  const place = settings?.cloudName ?? settings?.bucket;
  const button = { type: "button" as const, "aria-disabled": busy || undefined };
  const look = cn(buttonVariants.small, busy && "opacity-60");

  async function testAgain() {
    const result = await act(id, () => testMediaAccountAction({ id }));
    if (!("ok" in result)) return;
    say(result.test.passed ? "The connection test passed." : `The connection test failed: ${stepText(result.test.step)}.`, !result.test.passed);
  }

  async function switchReadOnly() {
    const result = await act(id, () => setMediaAccountLimitsAction({ id, readOnly: !readOnly }));
    if ("ok" in result) say(readOnly ? `${name} may take new files again.` : `${name} is read-only: it serves its files and takes no new ones.`);
  }

  async function measure() {
    const result = await act(id, () => measureMediaAccountAction({ id }));
    if ("ok" in result) say(MEASURED[result.result.status], result.result.status !== "measured" && result.result.status !== "partial");
  }

  async function remove(typedName: string) {
    const result = await act(id, () => removeMediaAccountAction({ id, typedName }), "It cannot be removed. Make it read-only instead: it keeps serving its files and takes no new ones.");
    if ("ok" in result) onRemoved(result.takesOver === "environment" ? `${name} is removed. The environment's account with the same id is used now.` : `${name} is removed.`);
  }

  return (
    <article aria-labelledby={`saved-account-${id}`} className={cn(cardClass, "space-y-5 p-4 s640:p-6")}>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h3 id={`saved-account-${id}`} tabIndex={-1} className="min-w-0 text-base font-semibold outline-none [overflow-wrap:anywhere]">
            {name}
          </h3>
          {readOnly ? <span className={badgeWarningClass}>Read-only</span> : null}
          <span className={testPassed ? badgeSuccessClass : testPassed === false ? badgeDangerClass : badgeClass}>{testPassed ? "Test passed" : testPassed === false ? "Test failed" : "Not tested"}</span>
        </div>
        <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
          {SERVICES[serviceOf(provider, settings)].label}
          {place ? `, ${place}` : ""}, id <span className="font-mono">{id}</span>
        </p>
        <p className="text-sm">
          {testPassed === null
            ? "No connection test has run, so it takes no new files."
            : testPassed
              ? `Last connection test: passed, ${formatDateTime(testedAt)}.`
              : `Last connection test, ${formatDateTime(testedAt)}: ${stepText(testFailedStep)}. It takes no new files until a test passes.`}
        </p>
        {unreadable ? <p className="text-sm text-destructive">The saved credentials cannot be opened with the current key. Enter the full set again.</p> : null}
      </div>

      {canReveal ? (
        // Stays open while a value is shown.
        <details open={revealed ? true : undefined}>
          <summary className="admin-disclosure min-h-6 w-fit text-sm [@media(pointer:coarse)]:min-h-11">
            Credentials<span className="sr-only"> of {name}</span>
          </summary>
          <ul className="mt-3 space-y-2">
            {secrets
              .filter((field) => field.saved)
              .map((field) => {
                const shown = revealed?.field === field.name;
                return (
                  <li key={field.name} className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
                    <span className="font-medium">{field.label}</span>
                    <code className={cn("min-w-0 break-all font-mono text-xs", !shown && "text-muted-foreground")}>{shown ? revealed.value : field.hint ? `…${field.hint}` : "saved"}</code>
                    <button {...button} className={look} aria-label={`${shown ? "Hide" : "Reveal"} ${field.label} of ${name}`} onClick={() => (shown ? onHide() : onReveal(field.name, field.label))}>
                      {shown ? "Hide" : "Reveal"}
                    </button>
                  </li>
                );
              })}
          </ul>
        </details>
      ) : null}

      {usage ? <StorageFigures usage={usage} /> : null}

      <div className="flex flex-wrap gap-2 border-t border-border pt-4">
        <button {...button} className={look} aria-label={`Edit ${name}`} onClick={onEdit}>
          Edit
        </button>
        {keyMissing ? null : (
          <>
            <button {...button} className={look} aria-label={`Test again: ${name}`} onClick={() => void testAgain()}>
              Test again
            </button>
            <button {...button} className={look} aria-label={`Measure now: ${name}`} onClick={() => void measure()}>
              Measure now
            </button>
          </>
        )}
        <button {...button} className={cn(look, quietButtonClass)} aria-label={`${readOnly ? "Take new files" : "Make read-only"}: ${name}`} onClick={() => void switchReadOnly()}>
          {readOnly ? "Take new files" : "Make read-only"}
        </button>
        <button {...button} className={cn(look, quietButtonClass)} aria-label={`Empty account: ${name}`} onClick={onEmpty}>
          Empty account
        </button>
      </div>

      <details>
        <summary className="admin-disclosure min-h-6 w-fit text-sm text-destructive [@media(pointer:coarse)]:min-h-11">
          Remove<span className="sr-only"> {name}</span>
        </summary>
        <div className="mt-3 max-w-md">
          <TypedConfirm expected={name} fieldLabel="Account name" actionLabel="Remove account" explanation="Removes the saved credentials and takes the account out of every upload chain. It is refused while a file, a file in the trash or a feedback avatar is on the account." pending={busy} onConfirm={(typed) => void remove(typed)} />
        </div>
      </details>
    </article>
  );
}
