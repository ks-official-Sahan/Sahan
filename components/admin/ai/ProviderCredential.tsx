"use client";

import { useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";

import TypedConfirm from "@/components/admin/ui/TypedConfirm";
import { buttonVariants, fieldClass, textareaClass } from "@/components/admin/ui/styles";
import { removeAiCredentialAction, revealAiCredentialAction, saveAiCredentialAction } from "@/lib/actions/ai-credentials";
import { toast } from "@/lib/admin/toast";
import type { CredentialView } from "@/lib/ai/credentials/core";
import { CREDENTIAL_REVEAL_MS, credentialErrorText, isRevealShowing, keyProblemText } from "./credential-copy";
import { useStepUp } from "./use-step-up";
import { confirmAction } from "@/components/admin/ui/ConfirmDialog";

// One provider's saved credential (spec 5.3). A super admin sees only that it is
// configured and where from, and enters the whole set to save. A developer also
// sees each secret's last 4 characters, reveals or copies a field (30 s on
// screen), and may change one field and keep the rest. Removing needs the
// provider's name typed. Values are never rendered except one revealed field.

type Result = { ok: boolean; error?: string; reason?: string; check?: { status: string; reason: string }; value?: string; takesOver?: string; step?: never };

export interface CredentialPanelProps {
  providerId: string;
  label: string;
  view: CredentialView;
  canManage: boolean;
  canReveal: boolean;
  environmentConfigured: boolean;
  keyProblem: "missing" | "short" | null;
  unreadable: boolean;
  stepUp: { factors: { totp: boolean; passkey: boolean }; secondsLeft: number };
}

const checkText = (check?: { status: string; reason: string }) =>
  check?.status === "ok"
    ? "Key checked: accepted."
    : check?.status === "failed"
      ? `Saved. The free key check did not pass (${check.reason}).`
      : "Saved. Not checked: this provider has no free check here.";

export default function ProviderCredential(props: CredentialPanelProps) {
  const { providerId, label, view, canManage, canReveal, environmentConfigured, keyProblem, unreadable, stepUp } = props;
  const router = useRouter();
  const id = useId();
  const step = useStepUp(stepUp);
  const [values, setValues] = useState<Record<string, string>>({});
  const [revealed, setRevealed] = useState<Record<string, { value: string; until: number }>>({});
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [checkFailed, setCheckFailed] = useState<{ check: { status: string; reason: string } } | null>(null);
  const saved = view.source === "saved";
  const off = !canManage || busy || step.busy || keyProblem !== null;

  // Hides a revealed value when its 30 seconds are up.
  useEffect(() => {
    if (Object.keys(revealed).length === 0) return;
    const timer = window.setInterval(() => {
      const at = Date.now();
      setNow(at);
      setRevealed((current) => Object.fromEntries(Object.entries(current).filter(([, entry]) => isRevealShowing(entry.until, at))));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [revealed]);

  async function reveal(field: string, copy: boolean) {
    const result = (await step.run(() => revealAiCredentialAction({ providerId, field }))) as Result;
    if (result.error === "step_up_cancelled") return;
    if (!result.ok || result.value === undefined) return setNotice(credentialErrorText(result.error ?? "unexpected", result.reason));
    if (copy) {
      try {
        await navigator.clipboard.writeText(result.value);
        toast.success("Copied.");
      } catch {
        setNotice("Could not copy: the browser refused the clipboard. Reveal the value instead.");
      }
      return;
    }
    setRevealed((current) => ({ ...current, [field]: { value: result.value!, until: Date.now() + CREDENTIAL_REVEAL_MS } }));
  }

  async function save(acceptFailedCheck: boolean) {
    const filled = Object.fromEntries(Object.entries(values).filter(([, value]) => value.trim() !== ""));
    if (!acceptFailedCheck && !(await confirmAction(`Save the ${label} credential? It replaces the environment's credential for this provider from the next request.`, "Save credential"))) return;
    setBusy(true);
    setNotice(null);
    try {
      const result = (await step.run(() => saveAiCredentialAction({ providerId, values: filled, acceptFailedCheck }))) as Result;
      if (result.ok) {
        setValues({});
        setCheckFailed(null);
        setNotice(checkText(result.check));
        router.refresh();
      } else if (result.error === "check_failed" && result.check) {
        setCheckFailed({ check: result.check });
      } else if (result.error !== "step_up_cancelled") {
        setNotice(credentialErrorText(result.error ?? "unexpected", result.reason));
      }
    } catch {
      setNotice(credentialErrorText("unexpected"));
    } finally {
      setBusy(false);
    }
  }

  async function remove(typedName: string) {
    setBusy(true);
    setNotice(null);
    try {
      const result = (await step.run(() => removeAiCredentialAction({ providerId, typedName }))) as Result;
      if (result.ok) {
        toast.info(result.takesOver === "environment" ? `${label}: the saved credential is removed. The environment's credential is used now.` : `${label}: the saved credential is removed. The provider is not configured and stops.`);
        router.refresh();
      } else if (result.error !== "step_up_cancelled") {
        setNotice(credentialErrorText(result.error ?? "unexpected", result.reason));
      }
    } catch {
      setNotice(credentialErrorText("unexpected"));
    } finally {
      setBusy(false);
    }
  }

  const sourceText = view.source === "saved" ? "Saved on this site" : view.source === "environment" ? "From the environment" : "Not configured";
  const fields = view.fields;

  return (
    <div className="space-y-5 pt-3">
      <p className="text-sm">
        <span className="font-semibold">Credential:</span> {sourceText}
        {view.source === "saved" && environmentConfigured ? <span className="text-muted-foreground"> · the environment&apos;s key is not used while this is saved</span> : null}
      </p>
      {unreadable ? (
        <p role="alert" className="text-sm text-destructive">
          The saved credential could not be opened with the current key. The environment&apos;s key is used if there is one.
        </p>
      ) : null}
      {keyProblem ? (
        <p role="alert" className="text-sm text-destructive">
          {keyProblemText(keyProblem)}
        </p>
      ) : null}

      {canReveal && saved ? (
        <ul className="space-y-3">
          {fields
            .filter((field) => field.saved)
            .map((field) => (
              <li key={field.name} className="flex flex-wrap items-center gap-3 text-sm">
                <span className="font-medium">{field.label}</span>
                <span className="font-mono text-muted-foreground">
                  {field.secret ? (field.hint ? `…${field.hint}` : "saved") : "saved"}
                </span>
                {revealed[field.name] && isRevealShowing(revealed[field.name].until, now) ? (
                  <output className="break-all font-mono text-xs" aria-live="polite">
                    {revealed[field.name].value}
                  </output>
                ) : null}
                <button type="button" className={buttonVariants.small} onClick={() => void reveal(field.name, false)} disabled={off} aria-label={`Reveal ${field.label}`}>
                  Reveal
                </button>
                <button type="button" className={buttonVariants.small} onClick={() => void reveal(field.name, true)} disabled={off} aria-label={`Copy ${field.label}`}>
                  Copy
                </button>
              </li>
            ))}
        </ul>
      ) : null}

      {canManage ? (
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void save(false);
          }}
        >
          <p className="text-xs text-muted-foreground">
            {canReveal
              ? "Leave a field blank to keep its saved value. Changing an address means entering every secret again."
              : "Enter the whole set. Saved values are never shown or reused."}
          </p>
          {fields.map((field) => {
            const fieldId = `${id}-${field.name}`;
            const multiline = field.name === "GOOGLE_PRIVATE_KEY";
            return (
              <div key={field.name} className="space-y-1.5">
                <label htmlFor={fieldId} className="text-sm font-medium">
                  {field.label}
                  {field.required ? "" : " (optional)"}
                </label>
                {multiline ? (
                  <textarea id={fieldId} className={textareaClass} rows={4} spellCheck={false} autoComplete="off" value={values[field.name] ?? ""} onChange={(e) => setValues({ ...values, [field.name]: e.target.value })} disabled={off} />
                ) : (
                  <input
                    id={fieldId}
                    className={fieldClass}
                    type={field.secret ? "password" : "text"}
                    autoComplete="off"
                    spellCheck={false}
                    value={values[field.name] ?? ""}
                    onChange={(e) => setValues({ ...values, [field.name]: e.target.value })}
                    disabled={off}
                    placeholder={canReveal && field.saved ? "Saved: leave blank to keep" : undefined}
                  />
                )}
              </div>
            );
          })}
          {checkFailed ? (
            <div className="space-y-2 rounded-lg border border-destructive/40 p-3 text-sm">
              <p>The free key check did not pass ({checkFailed.check.reason}). A provider may simply be down.</p>
              <button type="button" className={buttonVariants.secondary} onClick={() => void save(true)} disabled={off}>
                Save anyway
              </button>
            </div>
          ) : (
            <button type="submit" className={buttonVariants.primary} disabled={off || fields.length === 0}>
              {busy || step.busy ? "Saving…" : "Save credential"}
            </button>
          )}
        </form>
      ) : null}

      {canManage && saved ? (
        <div className="space-y-3 border-t border-border pt-4">
          <h3 className="text-sm font-semibold">Remove the saved credential</h3>
          <TypedConfirm
            expected={label}
            fieldLabel="Provider name"
            actionLabel="Remove saved credential"
            explanation={
              environmentConfigured
                ? "Removes only the saved credential. The environment's credential takes over."
                : "Removes only the saved credential. With no environment credential, this provider stops."
            }
            pending={busy}
            onConfirm={(typed) => void remove(typed)}
          />
        </div>
      ) : null}

      {notice ? (
        <p role="status" className="text-sm">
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
