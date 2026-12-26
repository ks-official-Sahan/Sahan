"use client";

import ActionForm, { ConfirmSubmitButton } from "@/components/admin/ui/ActionForm";
import { SwitchRow } from "@/components/admin/settings/SettingsFields";
import type { ActionState } from "@/lib/actions/state";

type Action = (previous: ActionState, formData: FormData) => Promise<ActionState>;

// One on/off switch with its own save. The checkbox is a native checkbox (no
// role=switch in the admin); saving asks for confirmation, since it changes what
// visitors or editors see at once. Without permission the box shows the state
// and there is no save button.
export default function AiSwitchForm({
  action,
  label,
  checked,
  disabled,
  confirmMessage,
  hint,
}: {
  action: Action;
  label: string;
  checked: boolean;
  disabled: boolean;
  confirmMessage: string;
  hint: string;
}) {
  return (
    <ActionForm action={action} className="space-y-4">
      <SwitchRow name="enabled" label={label} hint={hint} on={checked} disabled={disabled} />
      {disabled ? null : (
        <ConfirmSubmitButton variant="small" pendingLabel="Saving..." confirmMessage={confirmMessage}>
          Save switch
        </ConfirmSubmitButton>
      )}
    </ActionForm>
  );
}
