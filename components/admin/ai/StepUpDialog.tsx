"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import OtpField from "@/components/admin/ui/OtpField";
import Sheet from "@/components/admin/ui/Sheet";
import { buttonVariants } from "@/components/admin/ui/styles";

// The unlock dialog. Shows only the methods the person has; focus lands on the first one.
export default function StepUpDialog({
  open,
  factors,
  busy,
  error,
  onCode,
  onPasskey,
  onClose,
}: {
  open: boolean;
  factors: { totp: boolean; passkey: boolean };
  busy: boolean;
  error: string | null;
  onCode: (code: string) => void;
  onPasskey: () => void;
  onClose: () => void;
}) {
  const id = useId();
  const firstRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) firstRef.current?.querySelector<HTMLElement>("input, button")?.focus();
  }, [open]);

  const none = !factors.totp && !factors.passkey;
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Confirm it is you"
      description="Use an authenticator app code or a passkey. Emailed and recovery codes do not work here."
    >
      <div ref={firstRef} className="space-y-6">
        {none ? (
          <p className="text-sm">
            Add an authenticator app or a passkey first.{" "}
            <Link href="/admin/account#security" className="font-semibold text-primary underline underline-offset-4">
              Add one in Account security
            </Link>
            .
          </p>
        ) : null}
        {factors.totp ? (
          <form
            onSubmit={(event: FormEvent<HTMLFormElement>) => {
              event.preventDefault();
              onCode(String(new FormData(event.currentTarget).get("code") ?? ""));
            }}
            className="space-y-4"
          >
            <OtpField id={`${id}-code`} label="Authenticator code" autoFocus={open} busy={busy} />
            <button type="submit" disabled={busy} className={buttonVariants.secondary}>
              Confirm
            </button>
          </form>
        ) : null}
        {factors.passkey ? (
          <button type="button" onClick={onPasskey} disabled={busy} className={buttonVariants.secondary}>
            Use a passkey
          </button>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
      </div>
    </Sheet>
  );
}
