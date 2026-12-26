"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { buttonVariants } from "@/components/admin/ui/styles";
import { reencryptAiCredentialsAction } from "@/lib/actions/ai-credentials";
import { useStepUp } from "./use-step-up";
import { confirmAction } from "@/components/admin/ui/ConfirmDialog";

// Encryption key rotation for saved credentials (spec 5.2, ticket #137). Shows whether the
// previous key can be removed, and for developers runs Re-encrypt. It never shows a key id,
// a value or a length. Provider names only, already labelled by the server.

export interface KeyRotationProps {
  previousSet: boolean;
  previousProblem: "missing" | "short" | null;
  /** The saved sets could not be read: nothing is known about the previous key. */
  readFailed: boolean;
  /** Set, usable, and no readable saved set needs it. */
  removable: boolean;
  needsPrevious: number;
  /** Provider names of saved sets that open with neither key. */
  unopenable: string[];
  canReencrypt: boolean;
  stepUp: { factors: { totp: boolean; passkey: boolean }; secondsLeft: number };
}

type Result =
  | { ok: true; resealed: string[]; current: number; unreadable: string[]; changed: string[] }
  | { ok: false; error?: string };

export default function KeyRotation(props: KeyRotationProps) {
  const { previousSet, previousProblem, readFailed, removable, needsPrevious, unopenable, canReencrypt, stepUp } = props;
  const router = useRouter();
  const step = useStepUp(stepUp);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  async function reencrypt() {
    if (!(await confirmAction("Re-encrypt every saved credential with AI_CREDENTIALS_KEY? Each one is resealed in one transaction. Nothing is sent to any provider.", "Re-encrypt"))) return;
    setBusy(true);
    setNotice(null);
    try {
      const result = (await step.run(() => reencryptAiCredentialsAction())) as Result;
      if (!result.ok && result.error === "step_up_cancelled") return;
      if (!result.ok) {
        setNotice(result.error === "key_unavailable" ? "Re-encrypt is off: AI_CREDENTIALS_KEY is not set or is too short." : "Re-encrypt did not run. Please try again.");
        return;
      }
      const parts = [`Resealed ${result.resealed.length}.`, `Already on the current key: ${result.current}.`];
      if (result.unreadable.length) parts.push(`Cannot be opened with either key: ${result.unreadable.join(", ")}.`);
      if (result.changed.length) parts.push(`Saved while this ran, left as it is: ${result.changed.join(", ")}. Run Re-encrypt again.`);
      setNotice(parts.join(" "));
      router.refresh();
    } catch {
      setNotice("Re-encrypt did not run. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 text-sm">
      {previousProblem ? (
        <p role="alert" className="text-destructive">
          AI_CREDENTIALS_KEY_PREVIOUS is shorter than 32 characters, so it is ignored.
        </p>
      ) : null}
      {readFailed && previousSet && !previousProblem ? (
        <p role="alert" className="text-destructive">
          Saved credentials could not be read, so it is not known whether the previous key is still needed. Keep AI_CREDENTIALS_KEY_PREVIOUS set and try again later.
        </p>
      ) : null}
      {!readFailed && previousSet && !previousProblem && needsPrevious > 0 ? (
        <p>
          {needsPrevious} saved {needsPrevious === 1 ? "credential still uses" : "credentials still use"} the previous key. Re-encrypt them before removing AI_CREDENTIALS_KEY_PREVIOUS.
        </p>
      ) : null}
      {removable ? (
        <p>The previous key can be removed: no saved credential uses it. Remove AI_CREDENTIALS_KEY_PREVIOUS in hosting, then redeploy.</p>
      ) : null}
      {unopenable.length > 0 ? (
        <p role="alert" className="text-destructive">
          Cannot be opened with either key: {unopenable.join(", ")}. Their environment credentials are used if set; otherwise enter them again.
        </p>
      ) : null}
      {canReencrypt && previousSet && !previousProblem && !readFailed && needsPrevious > 0 ? (
        <button type="button" className={buttonVariants.secondary} onClick={reencrypt} disabled={busy || step.busy}>
          Re-encrypt saved credentials
        </button>
      ) : null}
      {notice ? (
        <p role="status" className="text-muted-foreground">
          {notice}
        </p>
      ) : null}
      {step.dialog}
    </div>
  );
}
