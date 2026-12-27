"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { confirmAction } from "@/components/admin/ui/ConfirmDialog";
import { setProviderPolicyAction } from "@/lib/actions/ai-policy";
import { toast } from "@/lib/admin/toast";
import type { PolicyAnswer, PolicyField } from "@/lib/ai/admin/policy";
import { POLICY_CONFIRM, POLICY_LABEL } from "./policy-copy";
import type { useStepUp } from "./use-step-up";

// One way to change a provider's paid use or prompt training, for the provider's page,
// the Providers list and Chains: ask first, then save through the MFA window. The caller
// owns the window (`step`) and must render `step.dialog`.

export type { PolicyAnswer, PolicyField };

export function usePolicyChange(step: ReturnType<typeof useStepUp>, version: number) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  // Controls wait for the refreshed page, so the next save carries the new version.
  const [refreshing, startRefresh] = useTransition();
  const [notice, setNotice] = useState<string | null>(null);

  /** True when the answer was saved. */
  async function change(provider: { id: string; label: string }, field: PolicyField, next: PolicyAnswer): Promise<boolean> {
    const { question, confirm } = POLICY_CONFIRM[field][next](provider.label);
    if (!(await confirmAction(question, confirm))) return false;
    setSaving(true);
    setNotice(null);
    try {
      const value = next === "environment" ? null : next === "allowed";
      const result = await step.run(() => setProviderPolicyAction({ providerId: provider.id, field, value, expectedVersion: version }));
      if (result.ok) {
        if (result.changed) toast.success(`${POLICY_LABEL[field]} saved.`);
        startRefresh(() => router.refresh());
        return true;
      }
      if (result.error === "step_up_cancelled") return false;
      setNotice(result.error === "stale" ? "Someone else changed this. Review their change first." : "The change could not be saved. Try again.");
      if (result.error === "stale") startRefresh(() => router.refresh());
    } catch {
      setNotice("The change could not be saved. Try again.");
    } finally {
      setSaving(false);
    }
    return false;
  }

  return { change, pending: saving || refreshing || step.busy, notice };
}
