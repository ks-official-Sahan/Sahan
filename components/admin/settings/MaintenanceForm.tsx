"use client";

import ActionForm, { Field, SubmitButton } from "@/components/admin/ui/ActionForm";
import type { Maintenance } from "@/lib/settings/schema";
import { updateMaintenanceAction } from "@/lib/actions/settings";

export default function MaintenanceForm({
  value,
  bypassConfigured,
}: {
  value: Maintenance;
  bypassConfigured: boolean;
}) {
  return (
    <ActionForm action={updateMaintenanceAction} className="space-y-4">
      <label className="flex items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          name="enabled"
          defaultChecked={value.enabled}
          className="size-4 shrink-0 rounded border-input"
        />
        Put the public site into maintenance mode
      </label>

      <Field label="Message shown to visitors" name="reason" multiline defaultValue={value.reason} />

      <Field
        label="Estimated end time (optional)"
        name="estimatedEndTime"
        type="datetime-local"
        defaultValue={value.estimatedEndTime ? value.estimatedEndTime.slice(0, 16) : undefined}
      />

      {bypassConfigured ? (
        <p className="text-xs text-muted-foreground">
          <code className="font-mono text-xs">MAINTENANCE_BYPASS_SECRET</code> is set. Open any URL once with <code className="font-mono text-xs">?bypass-secret=&lt;the secret&gt;</code> to get a two hour bypass cookie for the real site, the same way the hidden admin unlock link works.
        </p>
      ) : (
        <p role="note" className="rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          <code className="font-mono text-xs">MAINTENANCE_BYPASS_SECRET</code> is not set, so there is no way to preview the live site while maintenance is on except from /admin itself.
        </p>
      )}

      <p className="text-xs text-muted-foreground">/admin, /api/admin and /api/cron keep working while maintenance is on.</p>

      <SubmitButton variant="secondary" pendingLabel="Saving...">Save maintenance mode</SubmitButton>
    </ActionForm>
  );
}
