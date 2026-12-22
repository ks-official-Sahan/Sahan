"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import Icon from "@/components/icons/Icon";
import ActionForm, { ConfirmSubmitButton, SubmitButton } from "@/components/admin/ui/ActionForm";
import { TrainingControl, TrainingFilterSelect } from "@/components/admin/chatbot/TrainingControl";
import SecretOnce from "@/components/admin/ui/SecretOnce";
import Sheet from "@/components/admin/ui/Sheet";
import type { ActionState } from "@/lib/actions/state";
import { matchesTraining, type TrainingFilter, type TrainingStatuses } from "@/lib/chatbot/knowledge/tags";
import { shownRepoIds } from "./shown-repos";
import { badgeClass, badgeWarningClass, buttonVariants, fieldClass, fieldCompactClass, tableClass, tableFrameClass, tdClass, thClass } from "@/components/admin/ui/styles";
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

// Row toggles stack one per row on phones; 24px meets WCAG 2.5.8 without relying on spacing.
const rowCheckClass = "block size-6 cursor-pointer accent-primary";

export function CreateApiClientForm() {
  return (
    <ActionForm action={createApiClientAction} className="space-y-5">
      <div>
        <label htmlFor="api-client-name" className="block text-sm font-medium">
          Name
        </label>
        <input id="api-client-name" name="name" required maxLength={80} placeholder="Developer site" autoComplete="off" aria-describedby="api-client-name-hint" className={`${fieldClass} mt-1.5`} />
        <p id="api-client-name-hint" className="mt-1.5 text-xs text-muted-foreground">
          Name it after the site that calls the API.
        </p>
      </div>
      <label className="flex items-start gap-3 rounded-xl border border-border p-4 text-sm">
        <input type="checkbox" name="showPackages" className="mt-0.5 size-4 accent-primary" />
        <span>
          <span className="font-medium">Include npm packages</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">
            Starts with the site&apos;s repository choices either way. Pick this client&apos;s own repositories and packages on its page.
          </span>
        </span>
      </label>
      <SubmitButton pendingLabel="Creating...">Create client</SubmitButton>
      <SecretReveal />
    </ActionForm>
  );
}

/** "New client" opens the create form in a Sheet. It stays open after success: the secret is shown there, once. */
export function NewApiClientSheet() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={buttonVariants.small} aria-haspopup="dialog">
        <Icon lucideIconName="Plus" className="size-4" />
        New client
      </button>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="New API client"
        description="You get a key id and a secret. Store both on the calling site: the secret is shown once."
      >
        {open ? <CreateApiClientForm /> : null}
      </Sheet>
    </>
  );
}

const ROTATE_MODES = [
  {
    value: "overlap",
    label: "Keep the current secret for 24 hours",
    hint: "Routine rotation. Both secrets work while you update the calling site.",
  },
  {
    value: "revoke",
    label: "Stop the current secret now",
    hint: "Use this if the secret leaked. The calling site fails until it has the new one.",
  },
] as const;

/** One "Rotate secret" button; the Sheet asks how, then shows the new secret once. */
export function RotateSecretSheet({ id, name, overlapUntil = null }: { id: string; name: string; overlapUntil?: string | null }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={buttonVariants.small} aria-haspopup="dialog">
        <Icon lucideIconName="RotateCw" className="size-4" />
        Rotate secret
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={`Rotate the secret for ${name}`} description="Makes a new secret. Choose what happens to the current one.">
        {open ? (
          <ActionForm action={rotateApiClientAction} showMessage={false} className="space-y-5">
            <Hidden id={id} />
            <fieldset className="space-y-3">
              <legend className="sr-only">What happens to the current secret</legend>
              {ROTATE_MODES.map((mode, index) => (
                <label
                  key={mode.value}
                  className="flex cursor-pointer items-start gap-3 rounded-xl border border-border p-4 text-sm transition-colors duration-150 has-[:checked]:border-primary has-[:checked]:bg-primary/5"
                >
                  <input type="radio" name="mode" value={mode.value} defaultChecked={index === 0} className="mt-0.5 size-4 accent-primary" />
                  <span>
                    <span className="font-medium">{mode.label}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">{mode.hint}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            {overlapUntil ? (
              <p className="rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
                An earlier secret still works until {overlapUntil}. Rotating again stops it now.
              </p>
            ) : null}
            <SubmitButton pendingLabel="Rotating...">Rotate secret</SubmitButton>
            <SecretReveal />
          </ActionForm>
        ) : null}
      </Sheet>
    </>
  );
}

/** Ends a rotation overlap early: the previous secret stops now. */
export function EndOverlapForm({ id, name }: { id: string; name: string }) {
  return (
    <ActionForm action={endApiClientOverlapAction}>
      <Hidden id={id} />
      <ConfirmSubmitButton variant="small" pendingLabel="Ending..." confirmMessage={`Stop the previous secret for ${name} now?`}>
        Stop previous secret now
      </ConfirmSubmitButton>
    </ActionForm>
  );
}

/** Revoke from the client's own page: that page is gone afterwards, so a success goes back to the list. */
export function RevokeApiClientForm({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  // Navigate inside the action, not in onResult: the revalidated page renders not-found and unmounts this form before any effect runs.
  const action = async (previous: ActionState, formData: FormData) => {
    const result = await deleteApiClientAction(previous, formData);
    if (result.ok) router.replace("/admin/api-clients");
    return result;
  };
  return (
    <ActionForm action={action} removesItself>
      <Hidden id={id} />
      <ConfirmSubmitButton variant="smallDanger" pendingLabel="Revoking..." confirmMessage={`Revoke ${name}? Its next request is refused. This cannot be undone.`}>
        Revoke
      </ConfirmSubmitButton>
    </ActionForm>
  );
}

/** The "Used for training" tags, on the site's own lists only. */
interface TrainingTags {
  statuses: TrainingStatuses;
  canManage: boolean;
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
  training,
}: {
  rows: RepoRow[];
  showPublicEvents: boolean;
  showPrivateEvents: boolean;
  /** `custom`: the client has its own choices saved. Off, the rows show the site's. */
  client?: { id: string; custom: boolean };
  training?: TrainingTags;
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
  const [trained, setTrained] = useState<TrainingFilter>();

  const toggle = (id: number) =>
    setFlipped((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const needle = query.trim().toLowerCase();
  const matches = (repo: RepoRow) =>
    (!needle || repo.name.toLowerCase().includes(needle)) &&
    (!training || matchesTraining(training.statuses, String(repo.id), trained)) &&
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
          {training ? <TrainingFilterSelect value={trained} onChange={setTrained} className="h-9" /> : null}
          <span className="text-xs tabular-nums text-muted-foreground" aria-live="polite">
            {visibleCount} of {rows.length} · {shown.size} in the feed
          </span>
        </div>
      </div>

      <div className={`${tableFrameClass} max-h-[32rem] overflow-y-auto`}>
        <table className={tableClass}>
          <caption className="sr-only">Repositories and how the feed shows them</caption>
          <thead className="sticky top-0 z-10 border-b border-border bg-muted">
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
                  {training ? (
                    <TrainingControl
                      kind="repository"
                      refId={String(repo.id)}
                      name={repo.name}
                      status={training.statuses[String(repo.id)]}
                      canManage={training.canManage}
                      // The saved choice, not an unsaved flip: the server reads what is saved.
                      canAdd={!repo.isPrivate && !repo.hidden}
                      className="mt-2"
                    />
                  ) : null}
                </th>
                <td className={tdClass}>
                  <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={shown.has(repo.id)}
                      onChange={() => toggle(repo.id)}
                      aria-label={`Show ${repo.name} in the feed`}
                      className={rowCheckClass}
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
export function PackagesForm({ rows, show, clientId, training }: { rows: PackageRow[]; show: boolean; clientId?: string; training?: TrainingTags }) {
  const [trained, setTrained] = useState<TrainingFilter>();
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
      {training ? <TrainingFilterSelect value={trained} onChange={setTrained} className="h-9" /> : null}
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
              <tr key={pkg.name} hidden={training && !matchesTraining(training.statuses, pkg.name, trained)} className="hover:bg-muted/30">
                <th scope="row" className={`${tdClass} font-normal`}>
                  <input type="hidden" name="knownPkg" value={pkg.name} />
                  <span className="break-all font-mono text-sm font-medium">{pkg.name}</span>
                  <span className="mt-1 block text-xs tabular-nums text-muted-foreground">
                    v{pkg.version} · {pkg.weeklyDownloads.toLocaleString("en-GB")} downloads a week
                  </span>
                  {training ? (
                    <TrainingControl
                      kind="package"
                      refId={pkg.name}
                      name={pkg.name}
                      status={training.statuses[pkg.name]}
                      canManage={training.canManage}
                      canAdd={pkg.shown}
                      className="mt-2"
                    />
                  ) : null}
                </th>
                <td className={tdClass}>
                  <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm">
                    <input type="checkbox" name="shownPkg" value={pkg.name} defaultChecked={pkg.shown} className={rowCheckClass} />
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
