import Link from "next/link";

import type { IncidentRow } from "@/lib/data/monitoring";
import { formatDateTime, relativeTime } from "@/lib/admin/format";
import { formatDuration } from "@/lib/monitoring/summary";
import { cn } from "@/lib/utils";

/** Incidents newest first. Open ones say so in words and red; resolved ones show how long they lasted. */
export default function IncidentList({ incidents, now, showProduct = false, empty }: { incidents: IncidentRow[]; now: number; showProduct?: boolean; empty: string }) {
  if (incidents.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">{empty}</p>;
  return (
    <ol className="divide-y divide-border">
      {incidents.map((incident) => {
        const open = incident.endedAt === null;
        const lasted = formatDuration((incident.endedAt?.getTime() ?? now) - incident.startedAt.getTime());
        return (
          <li key={incident.id} className="flex gap-3 py-3 first:pt-0 last:pb-0">
            <span aria-hidden="true" className={cn("mt-1.5 size-2 shrink-0 rounded-full", open ? "bg-destructive" : "bg-muted-foreground/50")} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                <p className="min-w-0 text-sm font-medium">
                  {incident.monitorName}
                  {showProduct ? (
                    <>
                      <span className="text-muted-foreground"> · </span>
                      <Link href={`/admin/monitoring/${incident.productId}`} className="text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
                        {incident.productName}
                      </Link>
                    </>
                  ) : null}
                </p>
                <p className={cn("shrink-0 text-xs tabular-nums", open ? "font-semibold text-destructive" : "text-muted-foreground")}>
                  {open ? `Ongoing · ${lasted}` : `Resolved · lasted ${lasted}`}
                </p>
              </div>
              <p className="mt-0.5 truncate text-xs text-muted-foreground" title={incident.lastMessage}>
                <time dateTime={incident.startedAt.toISOString()} title={formatDateTime(incident.startedAt)}>
                  Started {relativeTime(incident.startedAt, now)}
                </time>
                {" · "}
                {incident.lastMessage}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
