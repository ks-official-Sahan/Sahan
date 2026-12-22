"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { restoreAiConfigAction } from "@/lib/actions/ai-history";
import { toast } from "@/lib/admin/toast";
import TypedConfirm from "@/components/admin/ui/TypedConfirm";
import { useStepUp } from "./use-step-up";

// The restore confirmation (ticket #145). The preview is on the page; this asks for the typed text, runs
// the restore through the MFA window, and shows the paid models a restore would start before it repeats.

export type RestoreTargetProp = { kind: "version"; version: number } | { kind: "defaults" };

const MESSAGE: Record<string, string> = {
  typed_mismatch: "The text does not match. Type it exactly as shown.",
  stale: "Someone else changed this. Review their change first.",
  not_found: "That version is no longer kept.",
  unreadable: "The saved AI setup could not be read, so nothing was changed.",
  unreadable_version: "That version cannot be read by this release, so it cannot be restored.",
  above_provider: "A model limit in that version would sit above its provider's limit now. Nothing was changed.",
  session_ended: "Your session ended. Sign in again.",
  not_allowed: "You cannot do that.",
  step_up_cancelled: "Unlock cancelled.",
};

export default function HistoryRestore({
  target,
  typedText,
  expectedVersion,
  explanation,
  actionLabel,
  stepUp,
}: {
  target: RestoreTargetProp;
  /** The exact text to type, also checked on the server. */
  typedText: string;
  expectedVersion: number;
  explanation: string;
  actionLabel: string;
  stepUp: { factors: { totp: boolean; passkey: boolean }; secondsLeft: number };
}) {
  const router = useRouter();
  const step = useStepUp(stepUp);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [starting, setStarting] = useState<string[] | null>(null);

  async function confirm(typed: string) {
    setPending(true);
    setNotice(null);
    try {
      const result = await step.run(() => restoreAiConfigAction({ target, expectedVersion, typed, confirmed: starting ?? [] }));
      if (result.ok) {
        toast.success(result.changed ? `Restored. This is version ${result.version}.` : "Nothing to restore: the setup is already this.");
        router.push("/admin/ai/history");
        router.refresh();
        return;
      }
      if (result.error === "confirmation_required") {
        setStarting(result.starting);
        setNotice(
          result.starting.length > 0
            ? `These paid models would start running: ${result.starting.join(", ")}. Confirm again to restore.`
            : "Confirm again to restore."
        );
        return;
      }
      setNotice(MESSAGE[result.error] ?? "Something went wrong. Please try again.");
      if (result.error === "stale") router.refresh();
    } catch {
      setNotice("Something went wrong. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-3">
      {notice ? (
        <p role="alert" className="text-sm text-destructive">
          {notice}
        </p>
      ) : null}
      <TypedConfirm
        expected={typedText}
        fieldLabel={`Type ${typedText} to confirm`}
        actionLabel={actionLabel}
        explanation={explanation}
        pending={pending || step.busy}
        pendingLabel="Restoring…"
        onConfirm={(typed) => void confirm(typed)}
      />
      {step.dialog}
    </div>
  );
}
