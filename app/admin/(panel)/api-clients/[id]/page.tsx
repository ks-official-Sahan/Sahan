import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { EndOverlapForm, GitHubFeedForm, PackagesForm, RevokeApiClientForm, RotateSecretSheet } from "@/components/admin/api-clients/ApiClientForms";
import UsageChart from "@/components/admin/api-clients/UsageChart";
import CopyField from "@/components/admin/ui/CopyField";
import FreshState from "@/components/admin/ui/FreshState";
import PageHeader from "@/components/admin/ui/PageHeader";
import { badgeWarningClass, cardClass, linkClass, tableClass, tableFrameClass, tdClass, thClass } from "@/components/admin/ui/styles";
import { auditScope, queryAudit } from "@/lib/admin/audit-query";
import { formatDateTime, relativeTime } from "@/lib/admin/format";
import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { parseApiClientConfig } from "@/lib/api-clients/config";
import { overlapUntil, packageRows, repoRows } from "@/lib/api-clients/rows";
import { usageBars } from "@/lib/api-clients/usage-chart";
import { repos } from "@/lib/data";
import { addCounts, requestTotal as total } from "@/lib/api-clients/summary";
import { readGitHubSnapshot } from "@/lib/github-feed/source";
import { log } from "@/lib/log";
import { readNpmSnapshot } from "@/lib/npm/source";
import { getSetting } from "@/lib/settings/service";
import ApiClientSkeleton from "./skeleton";

export const metadata: Metadata = { title: "API client" };

// Read outside the component: a server render is one request, and this is its clock.
const clock = () => Date.now();

const DAYS = 30;
const DAY_MS = 86_400_000;

const ACTION_LABEL: Record<string, string> = {
  "apiClient.created": "Created",
  "apiClient.configured": "Configured",
  "apiClient.secret_rotated": "Secret rotated",
  "apiClient.overlap_ended": "Overlap ended",
  "apiClient.deleted": "Revoked",
};

const dayLabel = (day: Date) => day.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

async function ApiClientPageContent({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("manageApiClients");
  const { id } = await params;
  const nowMs = clock();
  const since = new Date(nowMs - (DAYS - 1) * DAY_MS);
  const canSeeAudit = hasPermission(user, "viewAuditLogs");
  const [client, siteFeed, snapshot, npm, days, history] = await Promise.all([
    repos.apiClients.find(id),
    getSetting("github.feed"),
    // GitHub down with no last good copy must not take the whole page with it: the section says so instead.
    readGitHubSnapshot().catch((error: unknown) => {
      log.warn("github snapshot unavailable in admin", { error: error instanceof Error ? error.message : String(error) });
      return null;
    }),
    readNpmSnapshot().catch((error: unknown) => {
      log.warn("npm snapshot unavailable in admin", { error: error instanceof Error ? error.message : String(error) });
      return null;
    }),
    repos.apiClients.usage(id, since),
    canSeeAudit ? queryAudit(auditScope({ entityType: "ApiClient", entityId: id }, user), null, 20) : null,
  ]);
  if (!client) notFound();
  const config = parseApiClientConfig(client.config);
  // A client without its own choices shows the site's, as the starting point for its own.
  const feed = config.github ?? siteFeed;

  const sum = (from: number) => addCounts(days.filter((row) => row.day.getTime() >= from));
  const overlap = overlapUntil(client.previousSecretUntil, nowMs);
  const today = sum(Date.UTC(new Date(nowMs).getUTCFullYear(), new Date(nowMs).getUTCMonth(), new Date(nowMs).getUTCDate()));
  const week = sum(nowMs - 7 * DAY_MS);
  const month = sum(0);
  const tiles = [
    { label: "Today (UTC)", counts: today },
    { label: "Last 7 days", counts: week },
    { label: `Last ${DAYS} days`, counts: month },
  ];

  return (
    <div className="w-full max-w-5xl space-y-10">
      <PageHeader
        title={client.name}
        back={{ href: "/admin/api-clients", label: "API clients" }}
        description={
          <>
            Created <span title={formatDateTime(client.createdAt)}>{relativeTime(client.createdAt, nowMs)}</span>
            {" · "}
            {client.lastUsedAt ? (
              <>
                last used <span title={formatDateTime(client.lastUsedAt)}>{relativeTime(client.lastUsedAt, nowMs)}</span>
              </>
            ) : (
              "never used"
            )}
          </>
        }
        actions={
          <>
            <RotateSecretSheet id={client.id} name={client.name} overlapUntil={overlap} />
            <RevokeApiClientForm id={client.id} name={client.name} />
          </>
        }
      />

      <section className="space-y-3" aria-labelledby="usage-heading">
        <h2 id="usage-heading" className="text-base font-semibold">
          Requests
        </h2>
        <p className="max-w-[70ch] text-sm text-muted-foreground">
          Signed requests to <code className="font-mono text-xs">/api/github/v1</code> from this client, counted per UTC day. A request with a wrong
          signature is refused before it is tied to a client, so it is not counted here.
        </p>
        <dl className="grid gap-4 s640:grid-cols-3">
          {tiles.map((tile) => (
            <div key={tile.label} className={cardClass}>
              <dt className="text-sm text-muted-foreground">{tile.label}</dt>
              <dd className="mt-1 text-2xl font-semibold tabular-nums">{total(tile.counts).toLocaleString("en-GB")}</dd>
              <dd className="mt-1 text-xs tabular-nums text-muted-foreground">
                {tile.counts.ok.toLocaleString("en-GB")} answered · {tile.counts.limited.toLocaleString("en-GB")} rate limited ·{" "}
                {tile.counts.failed.toLocaleString("en-GB")} failed
              </dd>
            </div>
          ))}
        </dl>
        {days.length === 0 ? (
          <p className="text-sm text-muted-foreground">No requests in the last {DAYS} days.</p>
        ) : (
          <>
            <UsageChart bars={usageBars(days, since.getTime(), DAYS)} />
            <details>
              <summary className="admin-disclosure text-sm">Requests per day</summary>
              <div className={`${tableFrameClass} mt-3`}>
              <table className={`${tableClass} s640:min-w-0`}>
                <caption className="sr-only">Requests per day, newest first</caption>
                <thead className="border-b border-border bg-muted/40">
                  <tr>
                    <th scope="col" className={thClass}>Day</th>
                    <th scope="col" className={`${thClass} text-right`}>Answered</th>
                    <th scope="col" className={`${thClass} text-right`}>Rate limited</th>
                    <th scope="col" className={`${thClass} text-right`}>Failed</th>
                    <th scope="col" className={`${thClass} text-right`}>Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {days.map((row) => (
                    <tr key={row.day.toISOString()}>
                      <th scope="row" className={`${tdClass} whitespace-nowrap font-normal`}>{dayLabel(row.day)}</th>
                      <td className={`${tdClass} text-right tabular-nums`}>{row.ok.toLocaleString("en-GB")}</td>
                      <td className={`${tdClass} text-right tabular-nums`}>{row.limited.toLocaleString("en-GB")}</td>
                      <td className={`${tdClass} text-right tabular-nums`}>{row.failed.toLocaleString("en-GB")}</td>
                      <td className={`${tdClass} text-right font-medium tabular-nums`}>{total(row).toLocaleString("en-GB")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </details>
          </>
        )}
              </section>

      <section className={`${cardClass} space-y-4`} aria-labelledby="credentials-heading">
        <h2 id="credentials-heading" className="text-base font-semibold">
          Credentials
        </h2>
        <CopyField className="max-w-md" label="Key id" value={client.keyId} hint="Sent by the calling site with every request. The secret is never shown again; rotate it to get a new one." />
        {overlap ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className={badgeWarningClass}>Previous secret works until {overlap}</p>
            <EndOverlapForm id={client.id} name={client.name} />
          </div>
        ) : null}
        <p className="text-xs text-muted-foreground">Rate limit: 30 requests a minute for each client. Answers are not stored, only counted.</p>
      </section>

      <div className="space-y-8 border-t border-border pt-8">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold tracking-tight">Feed</h2>
          <p className="max-w-[70ch] text-sm text-muted-foreground">What this client&apos;s calls return. Until you save its own choices, it follows the site&apos;s.</p>
        </div>
      <section className="space-y-4" aria-labelledby="repos-heading">
        <h3 id="repos-heading" className="text-base font-semibold">
          GitHub feed
        </h3>
        {snapshot ? (
          <GitHubFeedForm
            rows={repoRows(snapshot, feed)}
            showPublicEvents={feed.showPublicEvents}
            showPrivateEvents={feed.showPrivateEvents}
            client={{ id: client.id, custom: config.github !== null }}
          />
        ) : (
          <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            GitHub could not be reached, so the repository choices are hidden until it answers. Saving without the repo list would clear them.
          </p>
        )}
      </section>

      <section className="space-y-4" aria-labelledby="packages-heading">
        <h3 id="packages-heading" className="text-base font-semibold">
          npm packages
        </h3>
        {npm ? (
          <PackagesForm rows={packageRows(npm.packages, config.packages)} show={config.packages.show} clientId={client.id} />
        ) : (
          <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            npm could not be reached, so the package choices are hidden until it answers. Saving without the package list would clear them.
          </p>
        )}
      </section>
      </div>

      {history ? (
        <section className="space-y-3" aria-labelledby="history-heading">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="history-heading" className="text-base font-semibold">
              History
            </h2>
            <Link href={`/admin/audit?entityType=ApiClient&entityId=${encodeURIComponent(client.id)}`} className={linkClass}>
              Open in the audit log
            </Link>
          </div>
          {history.rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing recorded for this client.</p>
          ) : (
            <ul className={`${cardClass} divide-y divide-border py-2`}>
              {history.rows.map((row) => (
                <li key={row.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5 text-sm">
                  <span className="font-medium">{ACTION_LABEL[row.action] ?? row.action}</span>
                  <span className="text-muted-foreground">
                    {row.actorEmail ?? "System"} · <span title={formatDateTime(row.createdAt)}>{relativeTime(row.createdAt, nowMs)}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
}

export default function ApiClientPage(props: Parameters<typeof ApiClientPageContent>[0]) {
  return (
    <Suspense fallback={<ApiClientSkeleton />}>
      <FreshState>
        <ApiClientPageContent {...props} />
      </FreshState>
    </Suspense>
  );
}
