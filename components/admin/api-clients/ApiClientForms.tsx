"use client";

import { useState } from "react";

import Icon from "@/components/icons/Icon";
import ActionForm, { ConfirmSubmitButton, SubmitButton } from "@/components/admin/ui/ActionForm";
import SecretOnce from "@/components/admin/ui/SecretOnce";
import { shownRepoIds } from "./shown-repos";
import { badgeClass, badgeWarningClass, fieldClass, fieldCompactClass, tableCheckClass, tableClass, tableFrameClass, tdClass, thClass } from "@/components/admin/ui/styles";
import {
  createApiClientAction,
  deleteApiClientAction,
  refreshGitHubFeedAction,
  rotateApiClientAction,
  endApiClientOverlapAction,
  updateApiClientPackagesAction,
  updateApiClientReposAction,
  updateGitHubFeedAction,
  updateSitePackagesAction,
} from "@/lib/actions/api-clients";

function SecretReveal() {
  return <SecretOnce className="mt-3" label="Secret" hint="Shown once, for two minutes. Store it on the calling site; it signs every request." />;
}

function Hidden({ id }: { id: string }) {
  return <input type="hidden" name="id" value={id} />;
}

export function CreateApiClientForm() {
  return (
    <ActionForm action={createApiClientAction} className="space-y-4">
      <label className="block text-sm font-medium">
        Name
        <input name="name" required maxLength={80} placeholder="Developer site" className={`${fieldClass} mt-1.5 font-normal`} />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="showPackages" className="size-4 accent-primary" />
        Show npm packages in this client&apos;s feed
      </label>
      <p className="max-w-[70ch] text-xs text-muted-foreground">
        The client starts with the site&apos;s repository choices. Pick its own repositories, packages and featured order afterwards, under Configure.
      </p>
      <SubmitButton pendingLabel="Creating...">Create client</SubmitButton>
      <SecretReveal />
    </ActionForm>
  );
}

/** `overlapUntil`: when the rotated-out secret stops working, as text; null when none is still valid. */
export function ApiClientActions({ id, name, overlapUntil = null }: { id: string; name: string; overlapUntil?: string | null }) {
  return (
    <div className="space-y-2">
      {overlapUntil ? <p className="text-sm text-muted-foreground">The previous secret still works until {overlapUntil}.</p> : null}
      <div className="flex flex-wrap items-start gap-2">
        <ActionForm action={rotateApiClientAction} showMessage={false}>
          <Hidden id={id} />
          <input type="hidden" name="mode" value="overlap" />
          <ConfirmSubmitButton
            variant="small"
            pendingLabel="Rotating..."
            confirmMessage={`Make a new secret for ${name}? The current one keeps working for 24 hours${overlapUntil ? ", and the previous one stops now" : ""}.`}
          >
            Rotate, keep old 24 h
          </ConfirmSubmitButton>
          <SecretReveal />
        </ActionForm>
        <ActionForm action={rotateApiClientAction} showMessage={false}>
          <Hidden id={id} />
          <input type="hidden" name="mode" value="revoke" />
          <ConfirmSubmitButton variant="small" pendingLabel="Rotating..." confirmMessage={`Make a new secret for ${name}? Every older secret stops working at once.`}>
            Rotate and revoke old now
          </ConfirmSubmitButton>
          <SecretReveal />
        </ActionForm>
        {overlapUntil ? (
          <ActionForm action={endApiClientOverlapAction}>
            <Hidden id={id} />
            <ConfirmSubmitButton variant="small" pendingLabel="Ending..." confirmMessage={`Stop the previous secret for ${name} now?`}>
              End overlap now
            </ConfirmSubmitButton>
          </ActionForm>
        ) : null}
        <ActionForm action={deleteApiClientAction} showMessage={false} removesItself>
          <Hidden id={id} />
          <ConfirmSubmitButton variant="smallDanger" pendingLabel="Revoking..." confirmMessage={`Revoke ${name}? Its next request is refused.`}>
            Revoke
          </ConfirmSubmitButton>
        </ActionForm>
      </div>
    </div>
  );
}

export interface RepoRow {
  id: number;
  name: string;
  isPrivate: boolean;
  isFork: boolean;
  isArchived: boolean;
  language: string | null;
  /** 1-based position in the featured list, or null. */
  featuredAt: number | null;
  hidden: boolean;
  shownPrivate: boolean;
}

const REPO_FILTERS = [
  ["all", "All repositories"],
  ["shown", "Shown in the feed"],
  ["notShown", "Not shown"],
  ["private", "Private"],
  ["public", "Public"],
  ["featured", "Featured"],
] as const;
type RepoFilter = (typeof REPO_FILTERS)[number][0];

/**
 * Repo choices. Without `client` it edits the site's own (/about, and every
 * client that has none of its own); with it, that one client's.
 */
export function GitHubFeedForm({
  rows,
  showPublicEvents,
  showPrivateEvents,
  client,
}: {
  rows: RepoRow[];
  showPublicEvents: boolean;
  showPrivateEvents: boolean;
  /** `custom`: the client has its own choices saved. Off, the rows show the site's. */
  client?: { id: string; custom: boolean };
}) {
  // One switch per repo. The stored settings are two lists (public repos that
  // are hidden, private repos that are shown); the hidden inputs below keep them.
  // Only the repos the user flipped are remembered; every other row follows the
  // saved settings, so a repo GitHub lists for the first time gets its default.
  // Cleared on a successful save: the saved values then already include the flips.
  const [flipped, setFlipped] = useState<ReadonlySet<number>>(new Set());
  const shown = shownRepoIds(rows, flipped);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<RepoFilter>("all");

  const toggle = (id: number) =>
    setFlipped((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const needle = query.trim().toLowerCase();
  const matches = (repo: RepoRow) =>
    (!needle || repo.name.toLowerCase().includes(needle)) &&
    (filter === "all" ||
      (filter === "shown" && shown.has(repo.id)) ||
      (filter === "notShown" && !shown.has(repo.id)) ||
      (filter === "private" && repo.isPrivate) ||
      (filter === "public" && !repo.isPrivate) ||
      (filter === "featured" && repo.featuredAt !== null));
  const visibleCount = rows.filter(matches).length;

  return (
    <ActionForm action={client ? updateApiClientReposAction : updateGitHubFeedAction} className="space-y-4" onResult={(state) => {
          if (state.ok) setFlipped(new Set());
        }}>
      {client ? (
        <>
          <Hidden id={client.id} />
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="custom" defaultChecked={client.custom} className="mt-0.5 size-4 accent-primary" />
            <span>
              Give this client its own repository choices
              <span className="block text-xs text-muted-foreground">
                Off: it follows the site&apos;s GitHub feed choices, and the choices below are not saved.
              </span>
            </span>
          </label>
        </>
      ) : null}
      <fieldset className="space-y-2 text-sm">
        <legend className="mb-1 font-medium">Activity</legend>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="showPublicEvents" defaultChecked={showPublicEvents} className="size-4 accent-primary" />
          Show public events
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="showPrivateEvents" defaultChecked={showPrivateEvents} className="size-4 accent-primary" />
          Show private events (as &ldquo;a private repository&rdquo;, never the repo name)
        </label>
      </fieldset>

      <div className="space-y-2">
        <h3 className="text-sm font-medium">Repositories</h3>
        <p className="max-w-[70ch] text-xs text-muted-foreground">
          Public repositories are in the feed unless you switch them off. Private ones stay out unless you switch them on, which shows their name and
          description to {client ? "this client" : "every caller without its own choices"}. Featured repositories come first, in the order you number them.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search repositories"
            aria-label="Search repositories"
            className={`${fieldCompactClass} w-full s480:w-64`}
          />
          <select value={filter} onChange={(event) => setFilter(event.target.value as RepoFilter)} aria-label="Filter repositories" className={fieldCompactClass}>
            {REPO_FILTERS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <span className="text-xs tabular-nums text-muted-foreground" aria-live="polite">
            {visibleCount} of {rows.length} · {shown.size} in the feed
          </span>
        </div>
      </div>

      <div className={tableFrameClass}>
        <table className={tableClass}>
          <caption className="sr-only">Repositories and how the feed shows them</caption>
          <thead className="border-b border-border bg-muted/40">
            <tr>
              <th scope="col" className={thClass}>Repository</th>
              <th scope="col" className={thClass}>In the feed</th>
              <th scope="col" className={thClass}>Featured order</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {/* A filtered-out row stays in the form, hidden, so saving never drops its choices. */}
            {rows.map((repo) => (
              <tr key={repo.id} hidden={!matches(repo)} className="hover:bg-muted/30">
                <th scope="row" className={`${tdClass} font-normal`}>
                  <input type="hidden" name="known" value={repo.id} />
                  {repo.isPrivate && shown.has(repo.id) ? <input type="hidden" name="shownPrivate" value={repo.id} /> : null}
                  {!repo.isPrivate && !shown.has(repo.id) ? <input type="hidden" name="hidden" value={repo.id} /> : null}
                  <span className="break-all font-medium">{repo.name}</span>
                  <span className="mt-1 flex flex-wrap items-center gap-1.5">
                    {repo.isPrivate ? (
                      <span className={badgeWarningClass}>
                        <Icon name="lock" className="size-3" />
                        Private
                      </span>
                    ) : (
                      <span className={badgeClass}>Public</span>
                    )}
                    {repo.isFork ? <span className={badgeClass}>Fork</span> : null}
                    {repo.isArchived ? <span className={badgeClass}>Archived</span> : null}
                    {repo.language ? <span className="text-xs text-muted-foreground">{repo.language}</span> : null}
                  </span>
                </th>
                <td className={tdClass}>
                  <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={shown.has(repo.id)}
                      onChange={() => toggle(repo.id)}
                      aria-label={`Show ${repo.name} in the feed`}
                      className={tableCheckClass}
                    />
                    <span className={shown.has(repo.id) ? undefined : "text-muted-foreground"}>{shown.has(repo.id) ? "Shown" : "Not shown"}</span>
                  </label>
                  {repo.isPrivate && shown.has(repo.id) ? <p className="text-xs text-warning">Private, visible to {client ? "this client" : "callers"}</p> : null}
                </td>
                <td className={tdClass}>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    name={`feature:${repo.id}`}
                    defaultValue={repo.featuredAt ?? ""}
                    placeholder="Not featured"
                    aria-label={`Featured order for ${repo.name}; blank for not featured`}
                    className={`${fieldCompactClass} w-32`}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {visibleCount === 0 ? <p className="px-4 py-6 text-center text-sm text-muted-foreground">No repository matches.</p> : null}
      </div>
      <SubmitButton variant="secondary" pendingLabel="Saving...">{client ? "Save repository choices" : "Save feed settings"}</SubmitButton>
    </ActionForm>
  );
}

export interface PackageRow {
  name: string;
  version: string;
  weeklyDownloads: number;
  shown: boolean;
  /** 1-based position in the featured list, or null. */
  featuredAt: number | null;
}

/** Package choices. Without `clientId` it edits the site's own (/about); with it, that one client's feed. */
export function PackagesForm({ rows, show, clientId }: { rows: PackageRow[]; show: boolean; clientId?: string }) {
  return (
    <ActionForm action={clientId ? updateApiClientPackagesAction : updateSitePackagesAction} className="space-y-4">
      {clientId ? <Hidden id={clientId} /> : null}
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="showPackages" defaultChecked={show} className="size-4 accent-primary" />
        {clientId ? "Show npm packages in this client\u2019s feed" : "Show the Packages section on the site"}
      </label>
      <p className="max-w-[70ch] text-xs text-muted-foreground">
        Every package is public on npm already; unticking one only leaves it out here. Featured packages come first, in the order you number them, then
        the rest by weekly downloads.
      </p>
      <div className={tableFrameClass}>
        <table className={tableClass}>
          <caption className="sr-only">npm packages and how {clientId ? "this client\u2019s feed" : "the site"} shows them</caption>
          <thead className="border-b border-border bg-muted/40">
            <tr>
              <th scope="col" className={thClass}>Package</th>
              <th scope="col" className={thClass}>Shown</th>
              <th scope="col" className={thClass}>Featured order</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((pkg) => (
              <tr key={pkg.name} className="hover:bg-muted/30">
                <th scope="row" className={`${tdClass} font-normal`}>
                  <input type="hidden" name="knownPkg" value={pkg.name} />
                  <span className="break-all font-mono text-sm font-medium">{pkg.name}</span>
                  <span className="mt-1 block text-xs tabular-nums text-muted-foreground">
                    v{pkg.version} · {pkg.weeklyDownloads.toLocaleString("en-GB")} downloads a week
                  </span>
                </th>
                <td className={tdClass}>
                  <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm">
                    <input type="checkbox" name="shownPkg" value={pkg.name} defaultChecked={pkg.shown} className={tableCheckClass} />
                    <span className="sr-only">Show {pkg.name}</span>
                    <span aria-hidden="true">Show</span>
                  </label>
                </td>
                <td className={tdClass}>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    name={`pkgFeature:${pkg.name}`}
                    defaultValue={pkg.featuredAt ?? ""}
                    placeholder="Not featured"
                    aria-label={`Featured order for ${pkg.name}; blank for not featured`}
                    className={`${fieldCompactClass} w-32`}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <SubmitButton variant="secondary" pendingLabel="Saving...">{clientId ? "Save package choices" : "Save packages"}</SubmitButton>
    </ActionForm>
  );
}

export function RefreshGitHubForm() {
  return (
    <ActionForm action={refreshGitHubFeedAction}>
      <SubmitButton variant="small" pendingLabel="Refreshing...">
        Refresh GitHub and npm data
      </SubmitButton>
    </ActionForm>
  );
}
