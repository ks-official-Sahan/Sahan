import type { Metadata } from "next";
import Link from "next/link";

import { ApiClientActions, CreateApiClientForm, GitHubFeedForm, PackagesForm, RefreshGitHubForm } from "@/components/admin/api-clients/ApiClientForms";
import CopyField from "@/components/admin/ui/CopyField";
import EmptyState from "@/components/admin/ui/EmptyState";
import PageHeader from "@/components/admin/ui/PageHeader";
import { buttonVariants, linkClass } from "@/components/admin/ui/styles";
import { formatDateTime, relativeTime } from "@/lib/admin/format";
import { requirePermission } from "@/lib/auth/dal";
import { parseApiClientConfig } from "@/lib/api-clients/config";
import { overlapUntil, packageRows, repoRows } from "@/lib/api-clients/rows";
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
import PanelLoading from "@/app/admin/(panel)/loading";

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

const requestCount = (counts: { ok: number; limited: number; failed: number } | undefined) =>
  counts ? counts.ok + counts.limited + counts.failed : 0;

/** One line on what a client's feed carries, for its card. */
function feedSummary(value: unknown): string {
  const config = parseApiClientConfig(value);
  const reposPart = config.github ? "Its own repository choices" : "Follows the site's repository choices";
  return `${reposPart} · npm packages ${config.packages.show ? "shown" : "not shown"}`;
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
  await requirePermission("manageApiClients");
  const nowMs = clock();
  const [clients, feed, sitePackages, snapshot, npm, usage] = await Promise.all([
    repos.apiClients.list(),
    getSetting("github.feed"),
    getSetting("npm.packages"),
    snapshotOrNull(),
    readNpmSnapshot().catch((error: unknown) => {
      log.warn("npm snapshot unavailable in admin", { error: error instanceof Error ? error.message : String(error) });
      return null;
    }),
    repos.apiClients.usageTotals(new Date(clock() - 29 * 86_400_000)),
  ]);
  const configured = Boolean(env.INTERNAL_SIGNING_SECRET);
  const rows = snapshot ? repoRows(snapshot, feed) : [];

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
      />

      {!configured ? (
        <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          INTERNAL_SIGNING_SECRET is not set on the server, so no client can be created or verified.
        </p>
      ) : null}

      <section className="space-y-4" aria-labelledby="clients-heading">
        <h2 id="clients-heading" className="text-base font-semibold">
          Clients
        </h2>
        {clients.length === 0 ? (
          <EmptyState title="No clients yet" description="Create one below, then give its key and secret to the calling site." />
        ) : (
          <ul className="grid items-start gap-4 s1280:grid-cols-2">
            {clients.map((client) => (
              <li key={client.id} className="flex min-w-0 flex-col gap-5 rounded-2xl border border-border bg-card p-5 s768:p-6">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <h3 className="min-w-0 break-words text-base font-semibold">
                    <Link href={`/admin/api-clients/${client.id}`} className={linkClass}>
                      {client.name}
                    </Link>
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    {client.lastUsedAt ? (
                      <>
                        Last used <span title={formatDateTime(client.lastUsedAt)}>{relativeTime(client.lastUsedAt, nowMs)}</span>
                      </>
                    ) : (
                      "Never used"
                    )}
                  </p>
                </div>
                <CopyField label="Key id" value={client.keyId} />
                <dl className="grid grid-cols-2 gap-4">
                  <div>
                    <dt className="text-xs font-medium text-muted-foreground">Requests, 30 days</dt>
                    <dd className="mt-1 text-xl font-semibold tabular-nums">{requestCount(usage.get(client.id)).toLocaleString("en-GB")}</dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-muted-foreground">Created</dt>
                    <dd className="mt-1 text-sm" title={formatDateTime(client.createdAt)}>
                      {relativeTime(client.createdAt, nowMs)}
                    </dd>
                  </div>
                </dl>
                <p className="text-sm text-muted-foreground">{feedSummary(client.config)}</p>
                <div className="flex flex-wrap items-start gap-2 border-t border-border pt-4">
                  <Link href={`/admin/api-clients/${client.id}`} className={buttonVariants.small}>
                    Configure<span className="sr-only"> {client.name}</span>
                  </Link>
                  <ApiClientActions id={client.id} name={client.name} overlapUntil={overlapUntil(client.previousSecretUntil, nowMs)} />
                </div>
              </li>
            ))}
          </ul>
        )}
        <details>
          <summary className="admin-disclosure text-sm">Create a client</summary>
          <div className="mt-4 max-w-3xl">
            <CreateApiClientForm />
          </div>
        </details>
      </section>

      <section className="space-y-4 border-t border-border pt-8" aria-labelledby="feed-heading">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="feed-heading" className="text-base font-semibold">
            GitHub feed
          </h2>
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
        {snapshot ? <GitHubFeedForm rows={rows} showPublicEvents={feed.showPublicEvents} showPrivateEvents={feed.showPrivateEvents} /> : null}
      </section>

      <section className="space-y-4 border-t border-border pt-8" aria-labelledby="packages-heading">
        <h2 id="packages-heading" className="text-base font-semibold">
          npm packages
        </h2>
        {npm ? (
          <>
            <p className="max-w-[70ch] text-sm text-muted-foreground">
              Packages published under <code className="font-mono text-xs">@sahan-sac</code>, read from the public npm registry without a token. Fetched{" "}
              <span title={formatDateTime(npm.fetchedAt)}>{relativeTime(new Date(npm.fetchedAt), nowMs)}</span>; refreshed hourly. These choices set the
              Packages section on the about page; each client has its own under Configure.
            </p>
            <PackagesForm rows={packageRows(npm.packages, sitePackages)} show={sitePackages.show} />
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
    <Suspense fallback={<PanelLoading variant="table" />}>
      <FreshState>
        <ApiClientsPageContent />
      </FreshState>
    </Suspense>
  );
}
