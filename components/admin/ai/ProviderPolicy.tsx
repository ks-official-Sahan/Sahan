"use client";

import { fieldClass } from "@/components/admin/ui/styles";
import { useId, useState } from "react";
import { useRouter } from "next/navigation";

import { setProviderPolicyAction } from "@/lib/actions/ai-policy";
import { toast } from "@/lib/admin/toast";
import { useStepUp } from "./use-step-up";
import { confirmAction } from "@/components/admin/ui/ConfirmDialog";

// Paid use and prompt-training permission for one provider (ticket #139). Each answer
// asks first, then runs through the MFA window. "Follow the environment" removes the
// saved answer. The saved version travels with each save.

type Answer = "environment" | "allowed" | "blocked";
export type PolicyField = "paidUse" | "promptTraining";

const LABEL: Record<PolicyField, string> = { paidUse: "Paid use", promptTraining: "Prompt training" };
// The empty choice: paid use follows the environment; prompt training has no environment value, so it is "Not decided".
const EMPTY: Record<PolicyField, string> = { paidUse: "Follow the environment", promptTraining: "Not decided" };
const HELP: Record<PolicyField, string> = {
  paidUse: "Allows requests to this provider to cost money.",
  promptTraining: "Allows chat messages to be sent to this provider, which may train on them.",
};

export default function ProviderPolicy({
  providerId,
  label,
  field,
  answer,
  nowText,
  version,
  canEdit,
  stepUp,
}: {
  providerId: string;
  /** The provider's name, used in words the user reads. */
  label: string;
  field: PolicyField;
  answer: Answer;
  /** What this means for the provider now (shown under the choice). */
  nowText: string;
  version: number;
  canEdit: boolean;
  stepUp: { factors: { totp: boolean; passkey: boolean }; secondsLeft: number };
}) {
  const router = useRouter();
  const step = useStepUp(stepUp);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const id = useId();

  async function choose(next: Answer) {
    if (next === answer) return;
    const value = next === "environment" ? null : next === "allowed";
    const choice = next === "environment" ? EMPTY[field].toLowerCase() : next === "allowed" ? "allow" : "block";
    const question = `${LABEL[field]} for ${label}: ${choice}? ${HELP[field]}`;
    if (!(await confirmAction(question, "Change it"))) return;
    setPending(true);
    setNotice(null);
    try {
      const result = await step.run(() => setProviderPolicyAction({ providerId, field, value, expectedVersion: version }));
      if (result.ok) {
        if (result.changed) toast.success(`${LABEL[field]} saved.`);
        router.refresh();
        return;
      }
      if (result.error === "step_up_cancelled") return;
      setNotice(result.error === "stale" ? "Someone else changed this. Review their change first." : "The change could not be saved. Try again.");
      if (result.error === "stale") router.refresh();
    } catch {
      setNotice("The change could not be saved. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="min-w-0 space-y-2">
      <label htmlFor={id} className="text-sm font-semibold">
        {LABEL[field]}
      </label>
      <p className="text-xs text-muted-foreground">{HELP[field]}</p>
      <p className="text-xs text-muted-foreground">Now: {nowText}</p>
      <select
        id={id}
        value={answer}
        disabled={!canEdit || pending || step.busy}
        onChange={(event) => void choose(event.target.value as Answer)}
        className={fieldClass}
      >
        <option value="environment">{EMPTY[field]}</option>
        <option value="allowed">Allowed</option>
        <option value="blocked">Not allowed</option>
      </select>
      <p role="status" className="text-xs text-muted-foreground">
        {notice}
      </p>
    </div>
  );
}
