"use client";

import { useState } from "react";

import Icon from "@/components/icons/Icon";
import Notice from "@/components/admin/ui/Notice";
import { buttonVariants } from "@/components/admin/ui/styles";
import { syncSiteFilesAction, type SiteSyncState } from "@/lib/actions/media";
import { SITE_CLOUD } from "@/lib/image-loader.mjs";
import { cn } from "@/lib/utils";

const files = (count: number) => `${count} site file${count === 1 ? "" : "s"}`;

const PROBLEM: Record<Extract<SiteSyncState, { ok: false }>["error"], string> = {
  no_account: `No Media account uses the Cloudinary cloud "${SITE_CLOUD}", which holds the site's files. Add that account, then sync again.`,
  refused: `Cloudinary did not accept the keys of the account for "${SITE_CLOUD}". Check its credentials, then sync again.`,
  unavailable: "Cloudinary did not answer. Sync again in a minute: files already added stay.",
  not_allowed: "You can no longer do this. Reload the page.",
  invalid: "The sync stopped. Sync again: files already added stay.",
  unexpected: "The sync stopped. Sync again: files already added stay.",
};

/** Lists the site's own photos and music from Cloudinary in the library, one bounded step at a time. */
export default function SyncSiteFiles({ onSynced }: { onSynced: () => void }) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const sync = async () => {
    setBusy(true);
    setProblem(null);
    setStatus("Reading the site's files…");
    let added = 0;
    let checked = 0;
    let stopped: string | null = null;
    try {
      let step: Extract<SiteSyncState, { ok: true }>["next"] = { type: "image", cursor: null };
      while (step) {
        const result: SiteSyncState = await syncSiteFilesAction(step);
        if (!result.ok) {
          stopped = PROBLEM[result.error];
          break;
        }
        added += result.added;
        checked += result.checked;
        step = result.next;
        if (step) setStatus(`${files(checked)} checked…`);
      }
    } catch {
      stopped = PROBLEM.unexpected;
    }
    setProblem(stopped);
    setStatus(stopped ? null : added > 0 ? `${files(added)} added.` : `Nothing new: ${files(checked)} checked.`);
    setBusy(false);
    if (added > 0) onSynced();
  };

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-3">
      <button type="button" className={cn(buttonVariants.small, "gap-1.5")} onClick={() => void sync()} disabled={busy}>
        <Icon lucideIconName="RotateCw" className="size-4" />
        {busy ? "Syncing…" : "Sync site files"}
      </button>
      <p role="status" className="text-sm text-muted-foreground tabular-nums">
        {status}
      </p>
      {problem ? (
        <Notice tone="danger" alert className="basis-full">
          <p>{problem}</p>
        </Notice>
      ) : null}
    </div>
  );
}
