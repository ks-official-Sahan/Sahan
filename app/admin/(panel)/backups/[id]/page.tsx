import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { RestorePanel, VerifyBackupForm } from "@/components/admin/backups/RestorePanel";
import { Figure, FigureStrip } from "@/components/admin/ui/FigureStrip";
import FreshState from "@/components/admin/ui/FreshState";
import PageHeader from "@/components/admin/ui/PageHeader";
import { badgeWarningClass, cardClass, tableClass, tableFrameClass, tdClass, thClass } from "@/components/admin/ui/styles";
import { formatDateTime, relativeTime } from "@/lib/admin/format";
import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { backupBytes, MAX_ADMIN_RESTORE_BYTES } from "@/lib/backup/admin-restore";
import { isBackupId, UNDO_WINDOW_MS } from "@/lib/backup/format";
import { currentBackupConfig } from "@/lib/backup/run";
import { readManifest, readRestoreMarker } from "@/lib/backup/store";
import BackupSkeleton from "./skeleton";

export const metadata: Metadata = { title: "Backup" };
// Verify and the restore steps run inside this page's function.
export const maxDuration = 60;

const clock = () => Date.now();

const size = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

const TRIGGER_LABEL: Record<string, string> = { cron: "Nightly", manual: "Back up now", cli: "Command line", "pre-restore": "Safety copy before a restore" };

async function BackupContent({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("manageBackups");
  const { id } = await params;
  if (!isBackupId(id)) notFound();
  const resolved = currentBackupConfig();
  if (!resolved.ok) notFound();
  const { config } = resolved;
  const [manifest, marker] = await Promise.all([readManifest(config.account, config.prefix, id), readRestoreMarker(config.account, config.prefix, id)]);
  if (!manifest) notFound();

  const nowMs = clock();
  const canRestore = hasPermission(user, "restoreBackups");
  const bytes = backupBytes(manifest);
  const rows = manifest.tables.reduce((sum, table) => sum + table.rows, 0);
  const tooLarge = bytes > MAX_ADMIN_RESTORE_BYTES;
  const undoOpen = marker ? nowMs - Date.parse(marker.at) < UNDO_WINDOW_MS : false;
  const date = manifest.createdAt.slice(0, 10);
  const tables = [...manifest.tables].sort((a, b) => b.rows - a.rows || a.name.localeCompare(b.name));

  return (
    <div className="space-y-8">
      <PageHeader
        back={{ href: "/admin/backups", label: "Backups" }}
        title={`Backup of ${formatDateTime(manifest.createdAt)}`}
        description={<span className="font-mono text-xs break-all">{manifest.id}</span>}
        actions={<VerifyBackupForm backupId={manifest.id} />}
      />

      <FigureStrip>
        <Figure label="Made">{relativeTime(new Date(manifest.createdAt), nowMs)}</Figure>
        <Figure label="Trigger">{manifest.trigger ? (TRIGGER_LABEL[manifest.trigger] ?? manifest.trigger) : "Not recorded"}</Figure>
        <Figure label="Size">{size(bytes)}</Figure>
        <Figure label="Rows">{rows.toLocaleString("en")}</Figure>
        <Figure label="Tables">{manifest.tables.length}</Figure>
        <Figure label="Key">
          <span className="font-mono text-sm">{manifest.keyId}</span>
        </Figure>
      </FigureStrip>

      {marker ? (
        <section aria-labelledby="undo-heading" className={`${cardClass} space-y-3 border-warning/50`}>
          <h2 id="undo-heading" className="text-base font-semibold">
            {undoOpen ? "This backup can undo a restore" : "Safety copy from a restore"}
          </h2>
          <p className="text-sm text-muted-foreground">
            Taken right before {marker.by} restored{" "}
            <a href={`/admin/backups/${marker.restoredFrom}`} className="font-mono text-xs underline">
              {marker.restoredFrom}
            </a>{" "}
            on {formatDateTime(marker.at)}.{" "}
            {undoOpen
              ? `Restoring it puts the data back as it was. It is kept until ${formatDateTime(new Date(Date.parse(marker.at) + UNDO_WINDOW_MS).toISOString())}.`
              : "The 30 day undo window has ended; normal retention applies."}
          </p>
          {undoOpen && canRestore && !tooLarge ? <RestorePanel backupId={manifest.id} date={date} email={user.email} undoGroups={marker?.groups ?? []} /> : null}
        </section>
      ) : null}

      <section className="space-y-3 border-t border-border pt-8" aria-labelledby="tables-heading">
        <h2 id="tables-heading" className="text-base font-semibold">
          Tables
        </h2>
        <div className={tableFrameClass}>
          <table className={tableClass}>
            <thead className="border-b border-border bg-muted/40">
              <tr>
                <th scope="col" className={thClass}>
                  Table
                </th>
                <th scope="col" className={`${thClass} text-right`}>
                  Rows
                </th>
                <th scope="col" className={`${thClass} hidden text-right s640:table-cell`}>
                  Size
                </th>
                <th scope="col" className={`${thClass} hidden s640:table-cell`}>
                  Columns
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {tables.map((table) => (
                <tr key={table.name}>
                  <td className={`${tdClass} font-mono text-xs`}>{table.name}</td>
                  <td className={`${tdClass} text-right tabular-nums`}>{table.rows.toLocaleString("en")}</td>
                  <td className={`${tdClass} hidden text-right tabular-nums s640:table-cell`}>{size(table.bytes)}</td>
                  <td className={`${tdClass} hidden tabular-nums s640:table-cell`}>{table.columns.length}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {manifest.excluded.length > 0 ? (
          <p className="text-xs text-muted-foreground">
            Not in any backup: <span className="font-mono">{manifest.excluded.join(", ")}</span> (sessions and one-time codes).
          </p>
        ) : null}
      </section>

      <section className="space-y-4 border-t border-border pt-8" aria-labelledby="restore-heading">
        <h2 id="restore-heading" className="text-base font-semibold">
          Restore
        </h2>
        <ul className="max-w-prose list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
          <li>Replaces the site&rsquo;s content, inbox, media records, settings and monitoring data with this backup&rsquo;s.</li>
          <li>Keeps accounts, roles, permissions, MFA, passkeys, sessions and the audit log exactly as they are now, plus the maintenance and IP allowlist settings, the chatbot&rsquo;s privacy approval and its two AI uses.</li>
          <li>Takes a safety backup of the current data first. That backup can undo the restore for 30 days.</li>
          <li>Puts the public site in maintenance mode while it runs, then back as it was.</li>
          <li>Needs the backup&rsquo;s date typed out and a code emailed to you.</li>
        </ul>
        {!canRestore ? (
          <p className="text-sm text-muted-foreground">Only developers and super admins can restore.</p>
        ) : tooLarge ? (
          <p className={badgeWarningClass}>Too large to restore here ({size(bytes)}). Use the command line below.</p>
        ) : (
          <RestorePanel backupId={manifest.id} date={date} email={user.email} undoGroups={null} />
        )}

        <details className="max-w-prose rounded-xl border border-border px-4 py-3 text-sm">
          <summary className="cursor-pointer font-medium">Restore from the command line</summary>
          <div className="mt-3 space-y-2 text-muted-foreground">
            <p>Check it, restore into the test schema, look around, then replace live data only on a fresh Neon branch:</p>
            <pre className="overflow-x-auto rounded-lg bg-muted px-3 py-2 font-mono text-xs text-foreground">
              {`pnpm db:backup verify ${manifest.id}
pnpm db:backup restore ${manifest.id} --schema sahan_test --replace
pnpm db:backup restore ${manifest.id} --schema ${manifest.schema} --replace --yes-replace-live`}
            </pre>
            <p>The command line restores every table in the backup, accounts included. See docs/backups.md.</p>
          </div>
        </details>
      </section>
    </div>
  );
}

export default function BackupPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<BackupSkeleton />}>
      <FreshState>
        <BackupContent params={params} />
      </FreshState>
    </Suspense>
  );
}
