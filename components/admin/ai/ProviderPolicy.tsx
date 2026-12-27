"use client";

import { fieldClass } from "@/components/admin/ui/styles";
import { useId } from "react";

import { POLICY_EMPTY, POLICY_HELP, POLICY_LABEL } from "./policy-copy";
import { usePolicyChange, type PolicyAnswer, type PolicyField } from "./use-policy-change";
import { useStepUp } from "./use-step-up";

// Paid use and prompt-training permission for one provider (ticket #139), on its page.
// "Follow the environment" removes the saved answer. The saved version travels with each save.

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
  answer: PolicyAnswer;
  /** What this means for the provider now (shown under the choice). */
  nowText: string;
  version: number;
  canEdit: boolean;
  stepUp: { factors: { totp: boolean; passkey: boolean }; secondsLeft: number };
}) {
  const step = useStepUp(stepUp);
  const policy = usePolicyChange(step, version);
  const id = useId();

  return (
    <div className="min-w-0 space-y-2">
      <label htmlFor={id} className="text-sm font-semibold">
        {POLICY_LABEL[field]}
      </label>
      <p className="text-xs text-muted-foreground">{POLICY_HELP[field]}</p>
      <p className="text-xs text-muted-foreground">Now: {nowText}</p>
      <select
        id={id}
        value={answer}
        disabled={!canEdit || policy.pending}
        onChange={(event) => void policy.change({ id: providerId, label }, field, event.target.value as PolicyAnswer)}
        className={fieldClass}
      >
        <option value="environment">{POLICY_EMPTY[field]}</option>
        <option value="allowed">Allowed</option>
        <option value="blocked">Not allowed</option>
      </select>
      {canEdit ? null : <p className="text-xs text-muted-foreground">Only a developer can change this.</p>}
      <p role="status" className="text-xs text-muted-foreground">
        {policy.notice}
      </p>
      {step.dialog}
    </div>
  );
}
