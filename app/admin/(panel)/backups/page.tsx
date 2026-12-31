import type { Metadata } from "next";
import Link from "next/link";

import { RunBackupForm } from "@/components/admin/backups/BackupForms";
import EmptyState from "@/components/admin/ui/EmptyState";
import PageHeader from "@/components/admin/ui/PageHeader";
import { badgeSuccessClass, badgeWarningClass, tableClass, tableFrameClass, tdClass, thClass } from "@/components/admin/ui/styles";
import { cn } from "@/lib/utils";
import { formatDateTime, relativeTime } from "@/lib/admin/format";
import { requirePermission } from "@/lib/auth/dal";
import { RESTORE_MAINTENANCE_REASON } from "@/lib/backup/admin-restore";
import { currentBackupConfig, lastBackupStatus } from "@/lib/backup/run";
import { readStandbyState, standbyConfigured, type StandbyState } from "@/lib/db/active";
import { getSetting } from "@/lib/settings/service";
import { listStoredBackups, type StoredBackup } from "@/lib/backup/store";
import { Suspense } from "react";
import FreshState from "@/components/admin/ui/FreshState";
import PanelLoading from "@/app/admin/(panel)/loading";

export const metadata: Metadata = { title: "Backups" };
// "Back up now" runs inside this page's function.
export const maxDuration = 60;

// Read outside the component: a server render is one request, and this is its clock.
const clock = () => Date.now();

/** The daily cron runs at 02:20 UTC; older than this means at least one run was missed. */
const STALE_MS = 36 * 60 * 60 * 1000;
const BACKUPS_SHOWN = 60;

const size = (bytes: number) => (bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(2)} MB`);

async function BackupsPageContent() {
  await requirePermission("manageBackups");
  const nowMs = clock();
  const resolved = currentBackupConfig();
  const withStandby = standbyConfigured();
  const [status, maintenance, standby, listing] = await Promise.all([
    lastBackupStatus(),
    getSetting("maintenance"),
    withStandby ? readStandbyState().catch(() => null) : null,
    resolved.ok
      ? listStoredBackups(resolved.config.account, resolved.config.prefix).then(
          (backups) => ({ ok: true as const, backups }),
          (error: unknown) => ({ ok: false as const, error: error instanceof Error ? error.message : String(error) })
        )
      : null,
  ]);
  const backups: StoredBackup[] = listing?.ok ? listing.backups : [];
  const newest = backups.find((backup) => backup.complete);
  const stale = resolved.ok && listing?.ok && (!newest || nowMs - Date.parse(newest.createdAt) > STALE_MS);

  return (
    <div className="space-y-8">
      <PageHeader
        title="Backups"
        description="A full, encrypted copy of the site's database schema goes to the backup bucket every night at 02:20 UTC, and whenever you press the button. Each backup is one consistent snapshot. Open a backup to verify it or restore it."
        actions={<RunBackupForm disabled={!resolved.ok} />}
      />

      {maintenance.enabled && maintenance.reason === RESTORE_MAINTENANCE_REASON ? (
        <div role="status" className="rounded-xl bg-warning/10 px-4 py-3 text-sm">
          The public site is in maintenance mode from a restore. If no restore is running now, it was left on:{" "}
          <Link href="/admin/settings" className="font-semibold underline underline-offset-2">
            turn it off in Settings
          </Link>
          .
        </div>
      ) : null}

      {!resolved.ok ? (
        <div role="alert" className="space-y-1 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          <p>{resolved.configured ? "Backups are set up incompletely:" : "Backups are off: no BACKUP_S3_* variables are set on the server."}</p>
          {resolved.configured ? (
            <ul className="list-disc pl-5">
              {resolved.problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      {listing && !listing.ok ? (
        <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          The backup bucket could not be listed: {listing.error}
        </p>
      ) : null}
      {stale ? (
        <p role="alert" className="rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          {newest ? `The newest backup is ${relativeTime(new Date(newest.createdAt), nowMs)} old.` : "There is no complete backup yet."} Check
          the cron logs, or back up now.
        </p>
      ) : null}

      <section className="space-y-3 border-t border-border pt-8" aria-labelledby="last-run-heading">
        <h2 id="last-run-heading" className="text-base font-semibold">
          Last run
        </h2>
        {status ? (
          <p className="text-sm">
            <span className={status.ok ? "font-medium text-success" : "font-medium text-destructive"}>{status.ok ? "Succeeded" : "Failed"}</span>{" "}
            <span className="tabular-nums">
              {relativeTime(new Date(status.at), nowMs)} ({status.trigger}, {Math.round(status.durationMs / 100) / 10} s)
            </span>
            {status.ok ? `: ${status.tables} tables, ${status.rows} rows, ${size(status.bytes ?? 0)}.` : `: ${status.error}`}
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">No run recorded yet.</p>
        )}
      </section>

      <section className="space-y-3 border-t border-border pt-8" aria-labelledby="standby-heading">
        <h2 id="standby-heading" className="text-base font-semibold">
          Standby database
        </h2>
        <Standby configured={withStandby} state={standby} nowMs={nowMs} />
      </section>

      <section className="space-y-3 border-t border-border pt-8" aria-labelledby="backups-heading">
        <h2 id="backups-heading" className="text-base font-semibold">
          Stored backups
        </h2>
        {backups.length === 0 ? (
          <EmptyState title="No backups yet" description="The first one is made by tonight's cron, or by the button above." />
        ) : (
          <div className={tableFrameClass}>
            <table className={tableClass}>
              <thead className="border-b border-border bg-muted/40">
                <tr>
                  <th scope="col" className={thClass}>Backup</th>
                  <th scope="col" className={`${thClass} hidden s640:table-cell`}>Made</th>
                  <th scope="col" className={thClass}>State</th>
                  <th scope="col" className={`${thClass} hidden s640:table-cell`}>Objects</th>
                  <th scope="col" className={`${thClass} hidden s640:table-cell`}>Size</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {backups.slice(0, BACKUPS_SHOWN).map((backup) => (
                  <tr key={backup.id} className="hover:bg-muted/30">
                    <td className={`${tdClass} font-mono text-xs break-all`}>{backup.complete ? <Link href={`/admin/backups/${backup.id}`} className="underline decoration-border underline-offset-4 hover:decoration-foreground">{backup.id}</Link> : backup.id}{backup.safety ? <span className="ml-2 font-sans text-xs font-semibold text-warning">Undo copy</span> : null}<span className="mt-0.5 block text-xs text-muted-foreground s640:hidden">{relativeTime(new Date(backup.createdAt), nowMs)} · {size(backup.bytes)}</span></td>
                    <td className={`${tdClass} tabular-nums hidden s640:table-cell`} title={formatDateTime(backup.createdAt)}>
                      {relativeTime(new Date(backup.createdAt), nowMs)}
                    </td>
                    <td className={tdClass}>
                      <span className={backup.complete ? badgeSuccessClass : badgeWarningClass}>
                        {backup.complete ? "Complete" : "Unfinished (removed after a day)"}
                      </span>
                    </td>
                    <td className={`${tdClass} tabular-nums hidden s640:table-cell`}>{backup.objects}</td>
                    <td className={`${tdClass} tabular-nums hidden s640:table-cell`}>{size(backup.bytes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

/** Which database the site uses and how old its copy in the other one is. Switching is automatic (lib/standby). */
function Standby({ configured, state, nowMs }: { configured: boolean; state: StandbyState | null; nowMs: number }) {
  if (!configured) return <p className="text-sm text-muted-foreground">Not set up: BACKUP_DATABASE_URL is missing, or names another schema than DATABASE_URL.</p>;
  if (!state) return <p className="text-sm text-muted-foreground">The state could not be read just now, because Redis did not answer.</p>;
  const onStandby = state.active === "backup";
  const late = !state.copy || nowMs - state.copy.at > STALE_MS;
  return (
    <div className="space-y-1 text-sm">
      <p>
        The site uses the <span className={onStandby ? "font-medium text-warning" : "font-medium"}>{onStandby ? "standby" : "primary"} database</span>
        {state.since ? ` since ${relativeTime(new Date(state.since), nowMs)}` : ""}.
        {onStandby ? " It goes back by itself when the primary's new period starts." : " It switches by itself when the primary reaches 95% of its Neon limits."}
      </p>
      <p className={late ? "font-medium text-warning" : undefined}>
        {state.copy ? `Last copy to the other database: ${relativeTime(new Date(state.copy.at), nowMs)}, ${state.copy.rows} rows.` : "Nothing was copied to the other database yet."}
      </p>
      {state.switching ? <p className="font-medium text-warning">A switch is running. Changes may be refused for a minute.</p> : null}
    </div>
  );
}

export default function BackupsPage() {
  return (
    <Suspense fallback={<PanelLoading variant="table" />}>
      <FreshState>
        <BackupsPageContent />
      </FreshState>
    </Suspense>
  );
}
