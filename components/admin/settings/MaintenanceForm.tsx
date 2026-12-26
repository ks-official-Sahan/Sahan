"use client";

import ActionForm, { Field, useActionResult } from "@/components/admin/ui/ActionForm";
import LocalDateTimeField from "@/components/admin/ui/LocalDateTimeField";
import Notice from "@/components/admin/ui/Notice";
import { fieldClass } from "@/components/admin/ui/styles";
import type { Maintenance } from "@/lib/settings/schema";
import { updateMaintenanceAction } from "@/lib/actions/settings";
import { cn } from "@/lib/utils";

import { SaveBar, SwitchRow } from "./SettingsFields";

function EndTime({ value }: { value: string | undefined }) {
  const message = useActionResult().fieldErrors?.estimatedEndTime;
  return (
    <div>
      <label htmlFor="maintenance-end" className="text-sm font-medium">
        Estimated end time (optional)
      </label>
      <LocalDateTimeField id="maintenance-end" name="estimatedEndTime" defaultValue={value} className={cn(fieldClass, "mt-1.5 s480:max-w-64")} />
      <p className="mt-1 text-xs text-muted-foreground">In your own time zone.</p>
      {message ? <p className="mt-1 text-xs text-destructive">{message}</p> : null}
    </div>
  );
}

export default function MaintenanceForm({
  value,
  bypassConfigured,
}: {
  value: Maintenance;
  bypassConfigured: boolean;
}) {
  return (
    <ActionForm action={updateMaintenanceAction} className="space-y-5">
      <SwitchRow
        name="enabled"
        label="Put the public site into maintenance mode"
        hint="Every visitor sees the message below instead of the site. /admin, /api/admin and /api/cron keep working."
        on={value.enabled}
      />

      <Field label="Message shown to visitors" name="reason" multiline defaultValue={value.reason} />
      <EndTime value={value.estimatedEndTime} />

      {bypassConfigured ? (
        <p className="text-xs text-muted-foreground">
          To see the real site during maintenance, open any URL once with <code className="break-all font-mono text-xs">?bypass-secret=&lt;the secret&gt;</code>. The secret is{" "}
          <code className="break-all font-mono text-xs">MAINTENANCE_BYPASS_SECRET</code>, and the pass lasts two hours.
        </p>
      ) : (
        <Notice tone="warning">
          <p>
            You cannot see the public site while maintenance is on: <code className="break-all font-mono text-xs">MAINTENANCE_BYPASS_SECRET</code> is not set.
          </p>
        </Notice>
      )}

      <SaveBar>Save maintenance mode</SaveBar>
    </ActionForm>
  );
}
