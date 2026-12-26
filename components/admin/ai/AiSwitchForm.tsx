"use client";

import { useId } from "react";

import ActionForm, { ConfirmSubmitButton } from "@/components/admin/ui/ActionForm";
import type { ActionState } from "@/lib/actions/state";
import { cn } from "@/lib/utils";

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
  const id = useId();
  return (
    <ActionForm action={action} className="space-y-4">
      <div className="flex items-start justify-between gap-6">
        <div className="min-w-0 space-y-1">
          <label htmlFor={id} className={cn("block text-sm font-semibold", !disabled && "cursor-pointer")}>
            {label}
          </label>
          <p id={`${id}-hint`} className="max-w-[60ch] text-xs text-muted-foreground">
            {hint}
          </p>
        </div>
        <input id={id} type="checkbox" name="enabled" defaultChecked={checked} disabled={disabled} aria-describedby={`${id}-hint`} className="admin-switch" />
      </div>
      {disabled ? null : (
        <ConfirmSubmitButton variant="small" pendingLabel="Saving..." confirmMessage={confirmMessage}>
          Save switch
        </ConfirmSubmitButton>
      )}
    </ActionForm>
  );
}
