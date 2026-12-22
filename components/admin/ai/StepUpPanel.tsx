"use client";

import Link from "next/link";
import { useId } from "react";

import { buttonVariants } from "@/components/admin/ui/styles";
import { useStepUp } from "./use-step-up";

// The MFA window for sensitive AI actions on the AI overview: the time left, Lock
// now, and the unlock dialog. Built on useStepUp, which other actions reuse.

function clock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  return `${m}:${String(seconds % 60).padStart(2, "0")}`;
}

export default function StepUpPanel({ secondsLeft, factors }: { secondsLeft: number; factors: { totp: boolean; passkey: boolean } }) {
  const id = useId();
  const step = useStepUp({ factors, secondsLeft });
  const hasAny = factors.totp || factors.passkey;

  return (
    <section aria-labelledby={`${id}-title`} className="space-y-4 rounded-2xl border border-border bg-card p-6">
      <div className="space-y-1">
        <h2 id={`${id}-title`} className="text-base font-semibold">
          Sensitive AI actions
        </h2>
        <p className="text-sm text-muted-foreground">
          Changing keys, chains or limits asks for an authenticator app code or a passkey. One check keeps them unlocked for 30 minutes in this session only.
        </p>
      </div>

      {!hasAny ? (
        <p className="text-sm">
          Add an authenticator app or a passkey to unlock these actions.{" "}
          <Link href="/admin/account#security" className="font-semibold text-primary underline underline-offset-4">
            Add one in Account security
          </Link>
          .
        </p>
      ) : step.open ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm">
            Unlocked. Time left{" "}
            <span role="timer" className="font-mono font-semibold tabular-nums">
              {clock(step.secondsLeft)}
            </span>
          </p>
          <button type="button" onClick={step.lockNow} disabled={step.busy} className={buttonVariants.small}>
            Lock now
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm">Locked. Confirm to change these settings.</p>
          <button type="button" onClick={() => void step.ask()} className={buttonVariants.primary}>
            Unlock with a check
          </button>
        </div>
      )}

      {step.notice ? (
        <p role="alert" className="text-sm text-destructive">
          {step.notice}
        </p>
      ) : null}
      {step.dialog}
    </section>
  );
}
