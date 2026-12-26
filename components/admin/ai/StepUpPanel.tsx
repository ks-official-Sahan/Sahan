"use client";

import Link from "next/link";
import { useId } from "react";

import Icon from "@/components/icons/Icon";
import { buttonVariants, linkClass } from "@/components/admin/ui/styles";
import { cn } from "@/lib/utils";
import { useStepUp } from "./use-step-up";

// The MFA window for sensitive AI actions, as one bar: locked or the time left,
// and the one button that changes it. Every sensitive action also opens the same
// check by itself, so the bar never takes the page's primary button. Built on
// useStepUp, which other actions reuse.

function clock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  return `${m}:${String(seconds % 60).padStart(2, "0")}`;
}

export default function StepUpPanel({ secondsLeft, factors }: { secondsLeft: number; factors: { totp: boolean; passkey: boolean } }) {
  const id = useId();
  const step = useStepUp({ factors, secondsLeft });
  const hasAny = factors.totp || factors.passkey;

  return (
    <section aria-labelledby={`${id}-title`} className="rounded-2xl border border-border bg-card px-4 py-3 shadow-[var(--admin-lift)] s640:px-5">
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-3 s640:grid-cols-[auto_minmax(0,1fr)_auto]">
        <span aria-hidden="true" className={cn("grid size-9 place-items-center self-start rounded-full bg-muted s640:self-center", step.open ? "text-success" : "text-muted-foreground")}>
          <Icon name={step.open ? "shield-check" : "lock"} className="size-4" />
        </span>
        <div className="min-w-0">
          <h2 id={`${id}-title`} className="text-sm font-semibold">
            Sensitive AI actions
          </h2>
          {!hasAny ? (
            <p className="text-sm text-muted-foreground">
              Changing keys, chains or limits needs an authenticator app or a passkey.{" "}
              <Link href="/admin/account#security" className={linkClass}>
                Add one in Account security
              </Link>
            </p>
          ) : step.open ? (
            <p className="text-sm text-muted-foreground">
              Unlocked. Time left{" "}
              <span role="timer" className="font-semibold tabular-nums text-foreground">
                {clock(step.secondsLeft)}
              </span>
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">Locked. Confirm to change these settings. One check lasts 30 minutes in this session.</p>
          )}
        </div>
        {!hasAny ? null : step.open ? (
          <button type="button" onClick={step.lockNow} disabled={step.busy} className={`${buttonVariants.small} col-start-2 justify-self-start s640:col-start-3`}>
            Lock now
          </button>
        ) : (
          <button type="button" onClick={() => void step.ask()} disabled={step.busy} className={`${buttonVariants.small} col-start-2 justify-self-start s640:col-start-3`}>
            Unlock with a check
          </button>
        )}
      </div>
      {step.notice ? (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {step.notice}
        </p>
      ) : null}
      {step.dialog}
    </section>
  );
}
