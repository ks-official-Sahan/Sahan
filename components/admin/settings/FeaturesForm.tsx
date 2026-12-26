"use client";

import ActionForm, { SubmitButton } from "@/components/admin/ui/ActionForm";
import { updateFeaturesAction } from "@/lib/actions/settings";
import type { Features } from "@/lib/settings/schema";

// The chatbot switch moved to Chatbot settings (#146); this form keeps the read-more flag.
export default function FeaturesForm({ value }: { value: Features }) {
  return (
    <ActionForm action={updateFeaturesAction} className="space-y-4">
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          name="readMoreEnabled"
          defaultChecked={value.readMoreEnabled}
          className="size-4 shrink-0 rounded border-input"
        />
        Enable &quot;read more&quot; expansion on long content
      </label>
      <SubmitButton variant="secondary" pendingLabel="Saving...">Save feature flags</SubmitButton>
    </ActionForm>
  );
}
