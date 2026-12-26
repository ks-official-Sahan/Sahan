"use client";

import { startAuthentication } from "@simplewebauthn/browser";
import { useEffect, useState } from "react";

import {
  beginPasskeyStepUpAction,
  beginTotpStepUpAction,
  completePasskeyStepUpAction,
  completeTotpStepUpAction,
  lockStepUpAction,
} from "@/lib/actions/step-up";
import { passkeyErrorMessage } from "@/lib/auth/passkey-browser";
import { toast } from "@/lib/admin/toast";
import { runWithStepUp, type StepUpRun } from "./run-with-step-up";
import StepUpDialog from "./StepUpDialog";
import { createAsker, createTicket, deadlineFrom, secondsRemaining } from "./step-up-state";

// One hook for the MFA window: the time left (from the clock), Lock now, and the
// dialog. `ask()` opens the dialog and resolves true on success, false on cancel,
// once. `run(action)` repeats a refused action once after a successful check.
// Later tickets call `run(() => theAction(input))` and nothing else.

type PasskeyOptions = Parameters<typeof startAuthentication>[0]["optionsJSON"];
type Factors = { totp: boolean; passkey: boolean };

const MESSAGES: Record<string, string> = {
  no_strong_factor: "Add an authenticator app or a passkey first.",
  limited: "Too many attempts. Wait a few minutes and try again.",
  invalid: "That did not match. Try again.",
  locked: "Too many wrong attempts. Start again in a few minutes.",
  expired: "That check expired. Start again.",
  step_up_cancelled: "Unlock cancelled.",
};

/** The guard's own text for a refused action (signed out, MFA setup, no permission) is shown as it is. */
function messageFor(error: string | undefined, message?: string): string {
  if (error === "not_allowed") return message ?? "You cannot do that.";
  return MESSAGES[error ?? ""] ?? "Something went wrong. Please try again.";
}

export function useStepUp({ factors, secondsLeft }: { factors: Factors; secondsLeft: number }) {
  // null until mounted, so the server and the first client render show the same text.
  const [clock, setClock] = useState<{ deadline: number | null; now: number } | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Created once; the dialog and the ticket live as long as the component.
  const [asker] = useState(() => createAsker(() => setDialogOpen(true), () => setDialogOpen(false)));
  const [ticket] = useState(() => createTicket(() => beginTotpStepUpAction()));

  useEffect(() => {
    const started = Date.now();
    setClock({ deadline: secondsLeft > 0 ? deadlineFrom(secondsLeft, started) : null, now: started });
    // Mount only: the server gave secondsLeft for this render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const remaining = clock ? secondsRemaining(clock.deadline, clock.now) : secondsLeft;
  const open = remaining > 0;

  // Recomputed from the clock on each tick and when the tab comes back: browsers slow timers in background tabs.
  useEffect(() => {
    if (!open) return;
    const sync = () => setClock((c) => (c && c.deadline !== null ? { ...c, now: Date.now() } : c));
    const timer = window.setInterval(sync, 1000);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [open]);

  // Unmounted while a check runs: the pending ask resolves false.
  useEffect(() => () => asker.finish(false), [asker]);

  function succeed(secondsLeft: number) {
    const now = Date.now();
    setClock({ deadline: deadlineFrom(secondsLeft, now), now });
    setError(null);
    ticket.forget();
    asker.finish(true);
    toast.success("Sensitive actions are unlocked for 30 minutes.");
  }

  function fail(error: string, message?: string, forget = false) {
    if (forget) ticket.forget();
    setError(messageFor(error, message));
  }

  async function submitCode(code: string) {
    setBusy(true);
    try {
      const held = await ticket.get();
      if (!held.ok) return fail(held.error, (held as { message?: string }).message);
      const result = await completeTotpStepUpAction({ challengeId: held.challengeId, code });
      if (result.ok) return succeed(result.secondsLeft);
      fail(result.error, (result as { message?: string }).message, result.error === "expired" || result.error === "locked");
    } catch {
      fail("unexpected");
    } finally {
      setBusy(false);
    }
  }

  async function usePasskey() {
    setBusy(true);
    // Starting a passkey expires the held code ticket (one open step-up challenge at a time).
    ticket.forget();
    try {
      const begun = await beginPasskeyStepUpAction();
      if (!begun.ok) return fail(begun.error, (begun as { message?: string }).message);
      let response: Awaited<ReturnType<typeof startAuthentication>>;
      try {
        response = await startAuthentication({ optionsJSON: begun.options as PasskeyOptions });
      } catch (failure) {
        return setError(passkeyErrorMessage(failure, window.location.hostname, "sign-in"));
      }
      const result = await completePasskeyStepUpAction({ challengeId: begun.challengeId, response });
      if (result.ok) return succeed(result.secondsLeft);
      fail(result.error, (result as { message?: string }).message);
    } catch {
      setError(messageFor("unexpected"));
    } finally {
      setBusy(false);
    }
  }

  async function lockNow() {
    setBusy(true);
    setNotice(null);
    try {
      const result = await lockStepUpAction();
      if (!result.ok) return setNotice(messageFor(result.error, (result as { message?: string }).message));
      setClock({ deadline: null, now: Date.now() });
      toast.success("Locked. Sensitive actions ask for a check again.");
    } catch {
      setNotice(messageFor("unexpected"));
    } finally {
      setBusy(false);
    }
  }

  function closeDialog() {
    ticket.forget();
    setError(null);
    asker.finish(false);
  }

  const run = <T extends StepUpRun>(action: () => Promise<T>) => runWithStepUp(action, () => asker.ask());

  const dialog = (
    <StepUpDialog open={dialogOpen} factors={factors} busy={busy} error={error} onCode={submitCode} onPasskey={usePasskey} onClose={closeDialog} />
  );

  return {
    /** Runs a sensitive action; a refused one asks for a check, then repeats once. */
    run,
    /** Opens the dialog; resolves true on success, false on cancel. */
    ask: () => asker.ask(),
    dialog,
    secondsLeft: remaining,
    open,
    lockNow,
    busy,
    notice,
  };
}
