import type { Metadata } from "next";
import Link from "next/link";

import { GitHubFeedForm, NewApiClientSheet, PackagesForm, RefreshGitHubForm } from "@/components/admin/api-clients/ApiClientForms";
import Sparkline from "@/components/admin/dashboard/Sparkline";
import { Figure, FigureStrip } from "@/components/admin/ui/FigureStrip";
import EmptyState from "@/components/admin/ui/EmptyState";
import PageHeader from "@/components/admin/ui/PageHeader";
import { badgeClass, badgeSuccessClass, badgeWarningClass } from "@/components/admin/ui/styles";
import { formatDateTime, relativeTime } from "@/lib/admin/format";
import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { trainingFor } from "@/lib/chatbot/knowledge/training";
import { parseApiClientConfig } from "@/lib/api-clients/config";
import { overlapUntil, packageRows, repoRows } from "@/lib/api-clients/rows";
import { clientUsage, fleetUsage, requestTotal, type ClientUsage } from "@/lib/api-clients/summary";
import type { ApiClientView } from "@/lib/data/api-clients";
import { cn } from "@/lib/utils";
import { repos } from "@/lib/data";
import { env } from "@/lib/env";
import { getGitHubSnapshot } from "@/lib/github-feed/source";
import type { GitHubSnapshot } from "@/lib/github-feed/types";
import { log } from "@/lib/log";
import { daysUntil } from "@/lib/github-feed/token-expiry";
import { readNpmSnapshot } from "@/lib/npm/source";
import { getSetting } from "@/lib/settings/service";
import { Suspense } from "react";
import FreshState from "@/components/admin/ui/FreshState";
import ApiClientsSkeleton from "./skeleton";

/** The feed refreshes hourly; a copy older than this means GitHub fetches are failing. */
const STALE_AFTER_MS = 2 * 3600 * 1000;

// The owner's GITHUB_TOKEN expiry as GitHub reported it (lib/github-feed/token-expiry.ts).
function TokenExpiryLine({ snapshot, nowMs }: { snapshot: GitHubSnapshot; nowMs: number }) {
  const expiresAt = snapshot.tokenExpiresAt;
  if (!expiresAt) return <p className="text-sm text-muted-foreground">GitHub token: no expiry reported.</p>;
  const daysLeft = daysUntil(expiresAt, nowMs);
  if (Date.parse(expiresAt) <= nowMs) return <p className="text-sm text-warning">GitHub token expired on {formatDateTime(expiresAt)}.</p>;
  return (
    <p className={`text-sm ${daysLeft <= 7 ? "text-warning" : "text-muted-foreground"}`}>
      GitHub token expires on {formatDateTime(expiresAt)} ({daysLeft === 0 ? "today" : daysLeft === 1 ? "tomorrow" : `in ${daysLeft} days`}).
    </p>
  );
}

export const metadata: Metadata = { title: "API clients" };

// Read outside the component: a server render is one request, and this is its clock.
const clock = () => Date.now();

const DAYS = 30;
const DAY_MS = 86_400_000;
const n = (value: number) => value.toLocaleString("en-GB");

/** One line on what a client's feed carries, for its card. */
function feedSummary(value: unknown): string {
  const config = parseApiClientConfig(value);
  const reposPart = config.github ? "Own repository choices" : "Site repository choices";
  return `${reposPart} · npm ${config.packages.show ? "shown" : "hidden"}`;
}

/** One client as a card. The whole card opens the client page, where its secret, feed and history live. */
function ClientCard({ client, usage, nowMs }: { client: ApiClientView; usage: ClientUsage; nowMs: number }) {
  const total = requestTotal(usage.counts);
  const overlap = overlapUntil(client.previousSecretUntil, nowMs);
  const status = !client.lastUsedAt ? { label: "Never used", className: badgeClass } : total > 0 ? { label: "Active", className: badgeSuccessClass } : { label: "Idle", className: badgeClass };
  return (
    <li className="group/card relative flex min-w-0 flex-col gap-4 rounded-2xl border border-border bg-card p-5 transition-[border-color,transform] duration-150 ease-out-strong hover:border-foreground/25 motion-safe:has-[a:active]:scale-[0.985]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-base font-semibold tracking-tight">
            {/* Stretched link: the card is one target, and its name is the link text. */}
            <Link href={`/admin/api-clients/${client.id}`} className="rounded-sm after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring">
              {client.name}
            </Link>
          </h3>
          <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">{client.keyId}</p>
        </div>
        <span className={cn(status.className, "shrink-0")}>{status.label}</span>
      </div>

      {overlap ? <p className={cn(badgeWarningClass, "self-start")}>Previous secret works until {overlap}</p> : null}

      {/* Fixed height so cards line up whether or not there is a trend to draw yet. */}
      <div className="flex h-8 items-end">
        {usage.trend.filter((value) => value > 0).length >= 3 ? (
          <Sparkline values={usage.trend} className="h-8 w-full" />
        ) : (
          <p className="text-xs text-muted-foreground">{total > 0 ? "Too few busy days for a trend" : `No requests in ${DAYS} days`}</p>
        )}
      </div>

      <dl className="grid grid-cols-3 gap-3 text-sm tabular-nums">
        <div>
          <dt className="text-xs text-muted-foreground">Requests</dt>
          <dd className="mt-0.5 font-medium">{n(total)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Rate limited</dt>
          <dd className={cn("mt-0.5 font-medium", usage.counts.limited > 0 && "text-warning")}>{n(usage.counts.limited)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Failed</dt>
          <dd className={cn("mt-0.5 font-medium", usage.counts.failed > 0 && "text-destructive")}>{n(usage.counts.failed)}</dd>
        </div>
      </dl>

      <p className="mt-auto border-t border-border pt-3 text-xs text-muted-foreground">
        {client.lastUsedAt ? <span title={formatDateTime(client.lastUsedAt)}>Used {relativeTime(client.lastUsedAt, nowMs)}</span> : "Not used yet"}
        {" · "}
        {feedSummary(client.config)}
      </p>
    </li>
  );
}

async function snapshotOrNull(): Promise<GitHubSnapshot | null> {
  try {
    return await getGitHubSnapshot();
  } catch (error) {
    log.warn("github snapshot unavailable in admin", { error: error instanceof Error ? error.message : String(error) });
    return null;
  }
}

async function ApiClientsPageContent() {
  const canTrain = hasPermission(await requirePermission("manageApiClients"), "manageChatbotTraining");
  const nowMs = clock();
  const since = new Date(nowMs - (DAYS - 1) * DAY_MS);
  const [clients, feed, sitePackages, snapshot, npm, usage, repositoryTraining, packageTraining] = await Promise.all([
    repos.apiClients.list(),
    getSetting("github.feed"),
    getSetting("npm.packages"),
    snapshotOrNull(),
    readNpmSnapshot().catch((error: unknown) => {
      log.warn("npm snapshot unavailable in admin", { error: error instanceof Error ? error.message : String(error) });
      return null;
    }),
    repos.apiClients.usageByClient(since),
    trainingFor("repository"),
    trainingFor("package"),
  ]);
  const configured = Boolean(env.INTERNAL_SIGNING_SECRET);
  const rows = snapshot ? repoRows(snapshot, feed) : [];
  const fleet = fleetUsage(clients, usage);

  return (
    <div className="space-y-8">
      <PageHeader
        title="API clients"
        description={
          <>
            Keys for your other sites to read the GitHub feed at <code className="font-mono text-xs">/api/github/v1</code>. Each request is signed with the
            client&apos;s secret; see docs/headless-api.md.
          </>
        }
        actions={configured ? <NewApiClientSheet /> : null}
      />

      {!configured ? (
        <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          INTERNAL_SIGNING_SECRET is not set on the server, so no client can be created or verified.
        </p>
      ) : null}

      {clients.length > 0 ? (
        <FigureStrip>
          <Figure label="Clients">
            {fleet.active}
            <span className="text-base text-muted-foreground">/{fleet.clients} active</span>
          </Figure>
          <Figure label={`Requests, ${DAYS} days`}>{n(requestTotal(fleet.counts))}</Figure>
          <Figure label="Rate limited" tone={fleet.counts.limited > 0 ? "font-normal text-warning" : undefined}>
            {n(fleet.counts.limited)}
          </Figure>
          <Figure label="Failed" tone={fleet.counts.failed > 0 ? "font-normal text-destructive" : undefined}>
            {n(fleet.counts.failed)}
          </Figure>
          <Figure label="Last request">
            {fleet.lastUsedAt ? <span title={formatDateTime(fleet.lastUsedAt)}>{relativeTime(fleet.lastUsedAt, nowMs)}</span> : <span className="text-muted-foreground">Never</span>}
          </Figure>
        </FigureStrip>
      ) : null}

      <section className="space-y-4" aria-labelledby="clients-heading">
        <h2 id="clients-heading" className="text-base font-semibold">
          Clients
        </h2>
        {clients.length === 0 ? (
          <EmptyState title="No clients yet" description="Create one with New client, then give its key id and secret to the calling site." />
        ) : (
          <ul className="grid gap-4 s640:grid-cols-2 s1280:grid-cols-3">
            {clients.map((client) => (
              <ClientCard key={client.id} client={client} usage={clientUsage(usage.get(client.id) ?? [], since.getTime(), DAYS)} nowMs={nowMs} />
            ))}
          </ul>
        )}
      </section>

      <div className="space-y-1 border-t border-border pt-8">
        <h2 className="text-lg font-semibold tracking-tight">Site feed</h2>
        <p className="max-w-[70ch] text-sm text-muted-foreground">What the site itself shows, and what every client without its own choices gets.</p>
      </div>

      <section className="space-y-4" aria-labelledby="feed-heading">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 id="feed-heading" className="text-base font-semibold">
            GitHub feed
          </h3>
          <RefreshGitHubForm />
        </div>
        {snapshot ? (
          <p className="text-sm text-muted-foreground">
            {snapshot.source === "token"
              ? "Read with GITHUB_TOKEN: private repos, private events and the contribution graph are available."
              : "GITHUB_TOKEN is not set, so only public repos and events are read and there is no contribution graph."}{" "}
            Fetched <span title={formatDateTime(snapshot.fetchedAt)}>{relativeTime(new Date(snapshot.fetchedAt), nowMs)}</span>; refreshed hourly. Private repos
            stay out until you switch them on, and never carry a link.
          </p>
        ) : (
          <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            GitHub could not be reached, so the repo settings are hidden until it answers. Saving without the repo list would clear them.
          </p>
        )}
        {snapshot?.source === "token" ? <TokenExpiryLine snapshot={snapshot} nowMs={nowMs} /> : null}
        {snapshot && nowMs - Date.parse(snapshot.fetchedAt) > STALE_AFTER_MS ? (
          <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            GitHub has not answered for over two hours, so callers get this older copy. Check that GITHUB_TOKEN has not expired or been revoked.
          </p>
        ) : null}
        {snapshot ? <GitHubFeedForm rows={rows} showPublicEvents={feed.showPublicEvents} showPrivateEvents={feed.showPrivateEvents} training={{ statuses: repositoryTraining, canManage: canTrain }} /> : null}
      </section>

      <section className="space-y-4 border-t border-border pt-8" aria-labelledby="packages-heading">
        <h3 id="packages-heading" className="text-base font-semibold">
          npm packages
        </h3>
        {npm ? (
          <>
            <p className="max-w-[70ch] text-sm text-muted-foreground">
              Packages published under <code className="font-mono text-xs">@sahan-sac</code>, read from the public npm registry without a token. Fetched{" "}
              <span title={formatDateTime(npm.fetchedAt)}>{relativeTime(new Date(npm.fetchedAt), nowMs)}</span>; refreshed hourly. These choices set the
              Packages section on the about page; each client can have its own on its page.
            </p>
            <PackagesForm rows={packageRows(npm.packages, sitePackages)} show={sitePackages.show} training={{ statuses: packageTraining, canManage: canTrain }} />
          </>
        ) : (
          <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            npm could not be reached, so the package settings are hidden until it answers. Saving without the package list would clear them.
          </p>
        )}
      </section>
    </div>
  );
}

export default function ApiClientsPage() {
  return (
    <Suspense fallback={<ApiClientsSkeleton />}>
      <FreshState>
        <ApiClientsPageContent />
      </FreshState>
    </Suspense>
  );
}
