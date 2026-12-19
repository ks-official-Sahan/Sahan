import type { ReactNode } from "react";

import Icon from "@/components/icons/Icon";
import ActionForm, { ConfirmSubmitButton, SubmitButton } from "@/components/admin/ui/ActionForm";
import { badgeClass, buttonVariants } from "@/components/admin/ui/styles";
import { deleteMonitorAction, runChecksAction, updateMonitorAction } from "@/lib/actions/monitoring";
import type { IncidentRow } from "@/lib/data/monitoring";
import { formatDateTime, relativeTime } from "@/lib/admin/format";
import { cn } from "@/lib/utils";

import IncidentList from "./IncidentList";
import MonitorForm, { type MonitorDefaults } from "./MonitorForm";
import { ms, pct, Sparkline, StatusBadge, summaryReset, uptimeTone, type MonitorRow } from "./shared";

function Stat({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className={cn("mt-1 text-base font-medium tabular-nums", className)}>{children}</dd>
    </div>
  );
}

const defaultsOf = (m: MonitorRow): MonitorDefaults => ({ id: m.id, kind: m.kind, name: m.name, enabled: m.enabled, config: m.config as Record<string, unknown> });

/** One Monitor as a disclosure row: brief figures collapsed, everything else (and its controls) expanded. A Down Monitor opens on load. */
export default function MonitorItem({
  monitor,
  incidents,
  canWrite,
  productId,
  now,
}: {
  monitor: MonitorRow;
  incidents: IncidentRow[];
  canWrite: boolean;
  productId: string;
  now: number;
}) {
  const checked = monitor.lastCheckedAt ? relativeTime(monitor.lastCheckedAt, now) : "Not checked yet";
  const latencyRange = monitor.sparkline.length > 1 ? `${Math.min(...monitor.sparkline)}–${Math.max(...monitor.sparkline)} ms` : "No data";

  return (
    <li className="rounded-xl border border-border bg-card transition-colors duration-150 has-[>details[open]]:border-foreground/20">
      <details className="group/monitor" open={monitor.status === "DOWN"}>
        <summary className={cn(summaryReset, "flex items-center gap-3 rounded-xl px-4 py-3.5 hover:bg-muted/50 s640:gap-4")}>
          <Icon lucideIconName="ChevronDown" className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 ease-[var(--ease-out)] group-open/monitor:rotate-180 motion-reduce:transition-none" />
          {/* A <summary> holds phrasing content and headings only, so the brief figures are spans. */}
          <span className="block min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <h3 className="truncate font-semibold">{monitor.name}</h3>
              <span className={badgeClass}>{monitor.kind === "GITHUB_ACTIONS" ? "GitHub" : monitor.kind}</span>
              {!monitor.enabled ? <span className={badgeClass}>Paused</span> : null}
            </span>
            {/* Phones: the brief figures sit under the name instead of in columns. */}
            <span className="mt-1 block text-xs tabular-nums text-muted-foreground s768:hidden">
              <span className={uptimeTone(monitor.uptime24h)}>{pct(monitor.uptime24h)}</span> · {ms(monitor.latencyMs)} · {checked}
            </span>
          </span>
          <span className="hidden shrink-0 items-center gap-6 text-right text-sm tabular-nums s768:flex">
            <span className={cn("w-20 font-medium", uptimeTone(monitor.uptime24h))}>
              <span className="sr-only">Uptime 24h </span>
              {pct(monitor.uptime24h)}
            </span>
            <span className="w-16 text-muted-foreground">
              <span className="sr-only">Last latency </span>
              {ms(monitor.latencyMs)}
            </span>
            <span className="hidden lg:block">
              <Sparkline values={monitor.sparkline} />
            </span>
            <span className="hidden w-24 text-xs text-muted-foreground s1280:block">
              <span className="sr-only">Last check </span>
              {checked}
            </span>
          </span>
          <StatusBadge status={monitor.status} />
        </summary>

        <div className="space-y-6 border-t border-border px-4 py-5 s640:px-5">
          <div className="flex flex-col gap-4 s640:flex-row s640:items-start s640:justify-between s640:gap-6">
            <div className="min-w-0 text-sm">
              <p className="text-xs font-medium text-muted-foreground">Last result</p>
              <p className={cn("mt-1 break-words", monitor.lastOk === false && "text-destructive")}>{monitor.lastMessage ?? "No checks yet"}</p>
              <p className="mt-1 text-xs text-muted-foreground">Checked {monitor.lastCheckedAt ? formatDateTime(monitor.lastCheckedAt) : "never"}</p>
            </div>
            {canWrite ? (
              <div className="flex shrink-0 flex-wrap gap-2">
                <ActionForm action={runChecksAction} showMessage={true}>
                  <input type="hidden" name="monitorId" value={monitor.id} />
                  <SubmitButton variant="small" pendingLabel="Checking...">
                    Check now<span className="sr-only"> {monitor.name}</span>
                  </SubmitButton>
                </ActionForm>
                <ActionForm action={deleteMonitorAction} removesItself>
                  <input type="hidden" name="id" value={monitor.id} />
                  <ConfirmSubmitButton variant="smallDanger" confirmMessage={`Delete the Monitor "${monitor.name}" and its history?`} pendingLabel="Deleting...">
                    Delete<span className="sr-only"> {monitor.name}</span>
                  </ConfirmSubmitButton>
                </ActionForm>
              </div>
            ) : null}
          </div>

          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 s640:grid-cols-3 lg:grid-cols-6">
            <Stat label="Uptime 24h" className={uptimeTone(monitor.uptime24h)}>{pct(monitor.uptime24h)}</Stat>
            <Stat label="Uptime 7d" className={uptimeTone(monitor.uptime7d)}>{pct(monitor.uptime7d)}</Stat>
            <Stat label="Uptime 30d" className={uptimeTone(monitor.uptime30d)}>{pct(monitor.uptime30d)}</Stat>
            <Stat label="Last latency">{ms(monitor.latencyMs)}</Stat>
            <Stat label="Latency 24h">{latencyRange}</Stat>
            <Stat label="Open incidents" className={monitor.openIncidents > 0 ? "font-semibold text-destructive" : undefined}>
              {monitor.openIncidents}
            </Stat>
          </dl>

          <div>
            <h4 className="text-xs font-medium text-muted-foreground">Recent incidents</h4>
            <div className="mt-3">
              <IncidentList incidents={incidents} now={now} empty="No recent incidents." />
            </div>
          </div>

          {canWrite ? (
            <details className="group/edit border-t border-border pt-4">
              <summary className={cn(buttonVariants.small, summaryReset, "w-fit group-open/edit:bg-muted")}>
                Edit<span className="sr-only"> {monitor.name}</span>
              </summary>
              <div className="mt-4 rounded-xl border border-border p-4 s640:p-5">
                <MonitorForm productId={productId} defaults={defaultsOf(monitor)} action={updateMonitorAction} submitLabel="Save monitor" />
              </div>
            </details>
          ) : null}
        </div>
      </details>
    </li>
  );
}
