"use client";

import { startAuthentication } from "@simplewebauthn/browser";
import Link from "next/link";
import { useEffect, useId, useState } from "react";

import OtpField from "@/components/admin/ui/OtpField";
import Sheet from "@/components/admin/ui/Sheet";
import { buttonVariants } from "@/components/admin/ui/styles";
import {
  beginPasskeyStepUpAction,
  beginTotpStepUpAction,
  completePasskeyStepUpAction,
  completeTotpStepUpAction,
  lockStepUpAction,
} from "@/lib/actions/step-up";
import { passkeyErrorMessage } from "@/lib/auth/passkey-browser";
import { toast } from "@/lib/admin/toast";

// The MFA window for sensitive AI actions: the time left, Lock now, and the
// unlock dialog (authenticator code or passkey). Reusable: a later action that is
// refused with "step_up_needed" opens the same dialog through `runWithStepUp`.

type PasskeyOptions = Parameters<typeof startAuthentication>[0]["optionsJSON"];

const MESSAGES: Record<string, string> = {
  forbidden: "You need the AI permission to unlock these actions.",
  no_strong_factor: "Add an authenticator app or a passkey first.",
  limited: "Too many attempts. Wait a few minutes and try again.",
  invalid: "That did not match. Try again.",
  locked: "Too many wrong attempts. Start again in a few minutes.",
  expired: "That check expired. Start again.",
  step_up_cancelled: "Unlock cancelled.",
};
const messageFor = (error: string | undefined) => MESSAGES[error ?? ""] ?? "Something went wrong. Please try again.";

function clock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  return `${m}:${String(seconds % 60).padStart(2, "0")}`;
}

type Unlock = { ok: true; secondsLeft: number } | { ok: false; error: string };

export default function StepUpPanel({ secondsLeft: initial, unlockable, hasStrongFactor }: { secondsLeft: number; unlockable: boolean; hasStrongFactor: boolean }) {
  const [left, setLeft] = useState(initial);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const formId = useId();
  const open = left > 0;

  useEffect(() => {
    if (!open) return;
    const timer = window.setInterval(() => setLeft((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [open]);

  // Opens the dialog and fetches a fresh ticket for codes: one ticket per open, not per try.
  async function openDialog() {
    setError(null);
    setDialogOpen(true);
    const begun = await beginTotpStepUpAction();
    if (!begun.ok) return setError(messageFor(begun.error));
    setChallengeId(begun.challengeId);
  }

  function finish(result: Unlock) {
    if (result.ok) {
      setLeft(result.secondsLeft);
      setDialogOpen(false);
      setChallengeId(null);
      toast.success("AI actions are unlocked for 30 minutes.");
    } else {
      setError(messageFor(result.error));
    }
  }

  async function submitCode(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!challengeId || busy) return;
    setBusy(true);
    const code = String(new FormData(event.currentTarget).get("code") ?? "");
    finish(await completeTotpStepUpAction({ challengeId, code }));
    setBusy(false);
  }

  async function usePasskey() {
    setBusy(true);
    setError(null);
    try {
      const begun = await beginPasskeyStepUpAction();
      if (!begun.ok) return setError(messageFor(begun.error));
      let response: Awaited<ReturnType<typeof startAuthentication>>;
      try {
        response = await startAuthentication({ optionsJSON: begun.options as PasskeyOptions });
      } catch (failure) {
        return setError(passkeyErrorMessage(failure, window.location.hostname, "sign-in"));
      }
      finish(await completePasskeyStepUpAction({ challengeId: begun.challengeId, response }));
    } finally {
      setBusy(false);
    }
  }

  async function lockNow() {
    setBusy(true);
    await lockStepUpAction();
    setLeft(0);
    setBusy(false);
    toast.success("Locked. Sensitive AI actions ask for a check again.");
  }

  return (
    <section aria-labelledby={`${formId}-title`} className="space-y-4 rounded-2xl border border-border bg-card p-6">
      <div className="space-y-1">
        <h2 id={`${formId}-title`} className="text-base font-semibold">
          Sensitive AI actions
        </h2>
        <p className="text-sm text-muted-foreground">
          Changing keys, chains or limits asks for an authenticator app code or a passkey. One check keeps them unlocked for 30 minutes in this session only.
        </p>
      </div>

      {!hasStrongFactor ? (
        <p className="text-sm">
          Add an authenticator app or a passkey to unlock these actions.{" "}
          <Link href="/admin/account#security" className="font-semibold text-primary underline underline-offset-4">
            Add one in Account security
          </Link>
          .
        </p>
      ) : open ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm">
            Unlocked. Time left{" "}
            <span role="timer" className="font-mono font-semibold tabular-nums">
              {clock(left)}
            </span>
          </p>
          <button type="button" onClick={lockNow} disabled={busy} className={buttonVariants.small}>
            Lock now
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm">Locked. Confirm to change these settings.</p>
          {unlockable ? (
            <button type="button" onClick={openDialog} className={buttonVariants.primary}>
              Unlock with a check
            </button>
          ) : null}
        </div>
      )}

      <Sheet
        open={dialogOpen}
        onClose={() => {
          setDialogOpen(false);
          setChallengeId(null);
          setError(null);
        }}
        title="Confirm it is you"
        description="Enter the code from your authenticator app, or use a passkey. Emailed and recovery codes do not work here."
      >
        <div className="space-y-6">
          {challengeId ? (
            <form onSubmit={submitCode} className="space-y-4">
              <OtpField id={`${formId}-code`} label="Authenticator code" autoFocus busy={busy} />
              <button type="submit" disabled={busy} className={buttonVariants.secondary}>
                Confirm
              </button>
            </form>
          ) : null}
          <button type="button" onClick={usePasskey} disabled={busy} className={buttonVariants.secondary}>
            Use a passkey
          </button>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </div>
      </Sheet>
    </section>
  );
}
