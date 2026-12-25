"use client";

import ActionForm, { ConfirmSubmitButton } from "@/components/admin/ui/ActionForm";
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
    <ActionForm action={action} className="space-y-3">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="enabled" defaultChecked={checked} disabled={disabled} className="size-4 shrink-0 rounded border-input" />
        {label}
      </label>
      <p className="text-xs text-muted-foreground">{hint}</p>
      {disabled ? null : (
        <ConfirmSubmitButton variant="secondary" pendingLabel="Saving..." confirmMessage={confirmMessage}>
          Save switch
        </ConfirmSubmitButton>
      )}
    </ActionForm>
  );
}
