"use client";

import { buttonVariants } from "@/components/admin/ui/styles";
import Link from "next/link";
import { useActionState, useState } from "react";

import TurnstileWidget from "@/components/security/TurnstileWidget";
import { requestPasswordResetAction } from "@/lib/actions/forgot-password";
import { idleState, type ActionState } from "@/lib/actions/state";
import { TURNSTILE_RESET_ACTION } from "@/lib/security/turnstile";

const field =
  "mt-2 block h-14 w-full rounded-xl border border-input bg-background px-4 text-base text-foreground transition-[border-color,box-shadow] duration-150 placeholder:text-muted-foreground hover:border-foreground/50 focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40";
const primary = `${buttonVariants.primary} w-full`;
const link =
  "text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export default function ForgotPasswordForm({ loginUrl, turnstile }: { loginUrl: string; turnstile: boolean }) {
  // Bumped after each attempt: remounts the widget, since a Turnstile token is single-use.
  const [attempt, setAttempt] = useState(0);
  const [state, action, pending] = useActionState(async (previous: ActionState, formData: FormData) => {
    const next = await requestPasswordResetAction(previous, formData);
    setAttempt((count) => count + 1);
    return next;
  }, idleState);

  return (
    <div className="rounded-3xl border border-border bg-card p-6 text-card-foreground shadow-[var(--admin-pop)] s480:p-8">
      <h1 className="text-xl font-semibold tracking-tight">Reset your password</h1>
      <p className="mt-1 text-sm text-muted-foreground">Enter your email and we&apos;ll send a reset link if there&apos;s an account.</p>

      {state.message ? (
        <p role="status" className="mt-4 rounded-md border border-border bg-muted px-3 py-2 text-sm">
          {state.message}
        </p>
      ) : (
        <form action={action} className="mt-5 space-y-4" noValidate>
          <div>
            <label htmlFor="email" className="text-sm font-semibold">
              Email
            </label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="username"
              autoFocus
              required
              maxLength={254}
              className={field}
            />
            {state.fieldErrors?.email ? <p className="mt-1 text-xs text-destructive">{state.fieldErrors.email}</p> : null}
          </div>

          {state.error ? (
            <p role="alert" className="text-sm text-destructive">
              {state.error}
            </p>
          ) : null}

          {turnstile ? <TurnstileWidget key={attempt} action={TURNSTILE_RESET_ACTION} /> : null}

          <button type="submit" disabled={pending} className={primary}>
            {pending ? "Sending..." : "Send reset link"}
          </button>
        </form>
      )}

      {/* A Link, not an anchor: a client navigation, prefetched, instead of a full reload. */}
      <Link href={loginUrl} className={`${link} mt-4 inline-block`}>
        Back to sign in
      </Link>
    </div>
  );
}
