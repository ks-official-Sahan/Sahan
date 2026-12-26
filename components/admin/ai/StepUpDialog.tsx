"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";

import Icon from "@/components/icons/Icon";
import OtpField from "@/components/admin/ui/OtpField";
import Sheet from "@/components/admin/ui/Sheet";

// The unlock dialog. Shows only the methods the person has; focus lands on the first one.
// The code has no button: the sixth digit sends it, and Enter works too.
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
  onCode: (code: string) => Promise<void>;
  onPasskey: () => void;
  onClose: () => void;
}) {
  const id = useId();
  const firstRef = useRef<HTMLDivElement>(null);
  // Which method is running or failed last, so its message sits beside it.
  const [tried, setTried] = useState<"code" | "passkey">("code");
  // Counts answered codes: a new key empties the field and puts the cursor back in it.
  const [answered, setAnswered] = useState(0);

  useEffect(() => {
    if (open) firstRef.current?.querySelector<HTMLElement>("input, button")?.focus();
  }, [open]);

  const none = !factors.totp && !factors.passkey;
  const codeError = tried === "code" ? error : null;
  const passkeyError = tried === "passkey" ? error : null;

  const submit = async (code: string) => {
    if (busy || code.length < 6) return;
    setTried("code");
    await onCode(code);
    setAnswered((count) => count + 1);
  };

  return (
    <Sheet open={open} onClose={onClose} title="Confirm it is you" description="This unlocks sensitive AI actions for 30 minutes.">
      <div ref={firstRef}>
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
            onSubmit={(event) => {
              event.preventDefault();
              void submit(String(new FormData(event.currentTarget).get("code") ?? ""));
            }}
          >
            <OtpField
              key={answered}
              id={`${id}-code`}
              label="Authenticator code"
              autoFocus={open}
              busy={busy}
              invalid={Boolean(codeError)}
              describedBy={`${id}-code-note`}
            />
            {/* One line of room for every state, so nothing below it jumps. */}
            <div id={`${id}-code-note`} className="mt-3 min-h-10 text-sm text-muted-foreground">
              {busy && tried === "code" ? (
                <p role="status">Checking the code...</p>
              ) : codeError ? (
                <p role="alert" className="text-destructive">
                  {codeError}
                </p>
              ) : (
                <p>Checked when you enter the last digit. Emailed and recovery codes do not work here.</p>
              )}
            </div>
          </form>
        ) : null}
        {factors.totp && factors.passkey ? (
          <div aria-hidden="true" className="my-5 flex items-center gap-3 text-xs text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
            or
          </div>
        ) : null}
        {factors.passkey ? (
          <>
            <button
              type="button"
              onClick={() => {
                setTried("passkey");
                onPasskey();
              }}
              disabled={busy}
              className="flex w-full items-center gap-3 rounded-2xl border border-input bg-background p-3 text-left transition-[border-color,background-color,transform] duration-150 ease-out-strong hover:border-foreground/50 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60 motion-safe:enabled:active:scale-[0.98]"
            >
              <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-muted">
                <Icon lucideIconName="KeyRound" className="size-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold">{busy && tried === "passkey" ? "Waiting for your passkey..." : "Use a passkey"}</span>
                <span className="block text-xs text-muted-foreground">Fingerprint, face, device PIN or security key</span>
              </span>
            </button>
            {passkeyError ? (
              <p role="alert" className="mt-3 text-sm text-destructive">
                {passkeyError}
              </p>
            ) : null}
          </>
        ) : null}
      </div>
    </Sheet>
  );
}
