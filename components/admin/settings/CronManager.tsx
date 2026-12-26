"use client";

import ActionForm, { SubmitButton } from "@/components/admin/ui/ActionForm";
import { insetListClass } from "@/components/admin/ui/styles";
import { runCronJobAction } from "@/lib/actions/settings";

const JOBS = [
  {
    id: "blog-publish",
    label: "Publish scheduled posts",
    description: "Publishes every scheduled post whose time has come.",
  },
  {
    id: "session-cleanup",
    label: "Clean up sessions",
    description: "Deletes expired and revoked sessions, and expired invite/reset tokens and MFA challenges.",
  },
  {
    id: "sign-in-links",
    label: "Renew sign-in links",
    description: "Emails a fresh sign-in link to active users whose last one expires within 3 days.",
  },
  {
    id: "audit-prune",
    label: "Prune audit log",
    description: "Deletes audit rows older than the retention period, and runs the other daily cleanups. Needs the settings permission.",
  },
] as const;

export default function CronManager({
  canRunCron,
  canRunAuditPrune,
}: {
  canRunCron: boolean;
  canRunAuditPrune: boolean;
}) {
  const visible = JOBS.filter((job) => (job.id === "audit-prune" ? canRunAuditPrune : canRunCron));
  if (visible.length === 0) return null;

  return (
    <ul className={insetListClass}>
      {visible.map((job) => (
        <li key={job.id} className="flex flex-col items-start gap-3 px-4 py-3.5 s480:flex-row s480:items-center s480:justify-between s480:gap-6">
          <div className="min-w-0 space-y-0.5">
            <div className="text-sm font-semibold">{job.label}</div>
            <div className="max-w-[60ch] text-xs text-muted-foreground">{job.description}</div>
          </div>
          <ActionForm action={runCronJobAction} showMessage={false}>
            <input type="hidden" name="job" value={job.id} />
            <SubmitButton variant="small" pendingLabel="Running...">
              Run now
            </SubmitButton>
          </ActionForm>
        </li>
      ))}
    </ul>
  );
}
