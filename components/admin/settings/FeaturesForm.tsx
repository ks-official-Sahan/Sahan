"use client";

import ActionForm from "@/components/admin/ui/ActionForm";
import { updateFeaturesAction } from "@/lib/actions/settings";
import type { Features } from "@/lib/settings/schema";

import { SaveBar, SwitchRow } from "./SettingsFields";

// The chatbot switch moved to Chatbot settings (#146); this form keeps the read-more flag.
export default function FeaturesForm({ value }: { value: Features }) {
  return (
    <ActionForm action={updateFeaturesAction} className="space-y-5">
      <SwitchRow
        name="readMoreEnabled"
        label={<>Enable &quot;read more&quot; expansion on long content</>}
        hint="Long text on the public site starts short, with a button that opens the rest."
        on={value.readMoreEnabled}
      />
      <SaveBar>Save feature flags</SaveBar>
    </ActionForm>
  );
}
