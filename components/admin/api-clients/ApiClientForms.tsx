"use client";

import ActionForm, { ConfirmSubmitButton, SubmitButton, useActionResult } from "@/components/admin/ui/ActionForm";
import CopyField from "@/components/admin/ui/CopyField";
import { fieldClass, tableClass, tdClass, thClass } from "@/components/admin/ui/styles";
import { cn } from "@/lib/utils";
import {
  createApiClientAction,
  deleteApiClientAction,
  refreshGitHubFeedAction,
  rotateApiClientAction,
  updateGitHubFeedAction,
} from "@/lib/actions/api-clients";

/** The secret from the surrounding form's last result, shown once. */
function SecretReveal() {
  const { ok, secret } = useActionResult();
  return ok && secret ? (
    <CopyField className="mt-3" label="Secret" value={secret} hint="Shown once. Store it on the calling site; it signs every request." autoCopy />
  ) : null;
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
      <SubmitButton pendingLabel="Creating...">Create client</SubmitButton>
      <SecretReveal />
    </ActionForm>
  );
}

export function ApiClientActions({ id, name }: { id: string; name: string }) {
  return (
    <div className="flex flex-wrap items-start gap-2">
      <ActionForm action={rotateApiClientAction} showMessage={false}>
        <Hidden id={id} />
        <ConfirmSubmitButton variant="small" pendingLabel="Rotating..." confirmMessage={`Make a new secret for ${name}? The current one stops working at once.`}>
          Rotate secret
        </ConfirmSubmitButton>
        <SecretReveal />
      </ActionForm>
      <ActionForm action={deleteApiClientAction} showMessage={false} removesItself>
        <Hidden id={id} />
        <ConfirmSubmitButton variant="smallDanger" pendingLabel="Revoking..." confirmMessage={`Revoke ${name}? Its next request is refused.`}>
          Revoke
        </ConfirmSubmitButton>
      </ActionForm>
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

export function GitHubFeedForm({
  rows,
  showPublicEvents,
  showPrivateEvents,
}: {
  rows: RepoRow[];
  showPublicEvents: boolean;
  showPrivateEvents: boolean;
}) {
  return (
    <ActionForm action={updateGitHubFeedAction} className="space-y-4">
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

      <div className="overflow-x-auto rounded-2xl border border-border bg-card">
        <table className={cn(tableClass, "min-w-0 s640:min-w-[40rem]")}>
          <caption className="sr-only">Repositories and how the feed shows them</caption>
          <thead className="border-b border-border bg-muted/40">
            <tr>
              <th scope="col" className={thClass}>Repository</th>
              <th scope="col" className={thClass}>Feature #</th>
              <th scope="col" className={thClass}>Hide</th>
              <th scope="col" className={thClass}>Show (private)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((repo) => (
              <tr key={repo.id} className="hover:bg-muted/30">
                <th scope="row" className={`${tdClass} font-normal`}>
                  <input type="hidden" name="known" value={repo.id} />
                  <span className="font-medium">{repo.name}</span>
                  <span className="ml-2 text-xs text-muted-foreground">
                    {[repo.isPrivate ? "private" : null, repo.isFork ? "fork" : null, repo.isArchived ? "archived" : null, repo.language]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </th>
                <td className={tdClass}>
                  <input
                    type="number"
                    name={`feature:${repo.id}`}
                    min={1}
                    max={99}
                    defaultValue={repo.featuredAt ?? ""}
                    aria-label={`Feature position for ${repo.name}`}
                    className={`${fieldClass} w-20`}
                  />
                </td>
                <td className={tdClass}>
                  <input type="checkbox" name="hidden" value={repo.id} defaultChecked={repo.hidden} aria-label={`Hide ${repo.name}`} className="size-4 accent-primary" />
                </td>
                <td className={tdClass}>
                  {repo.isPrivate ? (
                    <input
                      type="checkbox"
                      name="shownPrivate"
                      value={repo.id}
                      defaultChecked={repo.shownPrivate}
                      aria-label={`Show private repo ${repo.name}`}
                      className="size-4 accent-primary"
                    />
                  ) : (
                    <span className="text-xs text-muted-foreground">public</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <SubmitButton variant="secondary" pendingLabel="Saving...">Save feed settings</SubmitButton>
    </ActionForm>
  );
}

export function RefreshGitHubForm() {
  return (
    <ActionForm action={refreshGitHubFeedAction}>
      <SubmitButton variant="small" pendingLabel="Refreshing...">
        Refresh GitHub data
      </SubmitButton>
    </ActionForm>
  );
}
