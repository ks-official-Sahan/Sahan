import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import Icon from "@/components/icons/Icon";
import { AccountsPanel, FilesPanel, StoragePanel, UploadsPanel } from "@/components/admin/media/overview/Panels";
import EmptyState from "@/components/admin/ui/EmptyState";
import { Figure, FigureStrip } from "@/components/admin/ui/FigureStrip";
import FreshState from "@/components/admin/ui/FreshState";
import PageHeader from "@/components/admin/ui/PageHeader";
import { buttonVariants } from "@/components/admin/ui/styles";
import { getOptionalUser, hasPermission } from "@/lib/auth/dal";
import { repos } from "@/lib/data";
import { log } from "@/lib/log";
import { formatBytes, loadMediaOverview, UPLOAD_DAYS } from "@/lib/media/overview";
import { mediaStorage } from "@/lib/media/storage";
import MediaOverviewSkeleton from "./skeleton";

export const metadata: Metadata = {
  title: "Media overview",
  robots: "noindex",
};

const count = (n: number | undefined) => (n === undefined ? "Unknown" : n.toLocaleString("en"));

async function MediaOverviewContent() {
  const user = await getOptionalUser();
  if (!user || user.mustChangePassword || !hasPermission(user, "viewMedia")) return notFound();

  const { storage, uploads, largest, unused, withoutAlt, accounts, names } = await loadMediaOverview({
    stats: repos.mediaStats,
    environment: async () => (await mediaStorage()).accounts.filter((account) => account.source === "environment"),
    onUnreadable: (part, error) => log.warn("media overview part unavailable", { part, error: error instanceof Error ? error.name : "unknown" }),
  });
  const accountsPanel = <AccountsPanel accounts={accounts} canManage={hasPermission(user, "manageMediaAccounts")} />;

  return (
    <div className="space-y-8">
      <PageHeader
        title="Media overview"
        description="What the library holds, where it is stored, and what needs a look. Files in the trash are not counted."
        actions={
          <Link href="/admin/media/library" className={buttonVariants.secondary}>
            Open the library
          </Link>
        }
      />
      {storage?.files === 0 ? (
        <>
          <EmptyState icon={<Icon name="camera" className="size-6" />} title="No files yet" description="Upload the first one in the library. Storage, uploads and files to tidy up then show here." />
          {accountsPanel}
        </>
      ) : (
        <>
          <FigureStrip>
            <Figure label="Files">{count(storage?.files)}</Figure>
            <Figure label="Storage, recorded here">{storage ? formatBytes(storage.bytes) : "Unknown"}</Figure>
            <Figure label={`Uploads, last ${UPLOAD_DAYS} days`}>{count(uploads?.total)}</Figure>
            <Figure label="Unused files">{count(unused?.total)}</Figure>
            <Figure label="Images without alt text">{count(withoutAlt?.total)}</Figure>
          </FigureStrip>
          {accountsPanel}
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
            <StoragePanel id="media-by-account" title="Storage by account" filter="account" shares={storage?.byAccount ?? null} />
            <StoragePanel id="media-by-kind" title="Storage by kind" filter="kind" shares={storage?.byKind ?? null} />
          </div>
          {/* The figure above already says when there were none. */}
          {uploads?.total === 0 ? null : <UploadsPanel uploads={uploads} />}
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
            <FilesPanel
              id="media-unused"
              title="Unused files"
              note={unused && unused.total > 0 ? `${formatBytes(unused.bytes)} no post or project uses, largest first. The site's own files are left out.` : "The site's own files are left out."}
              empty="Every uploaded file is in use."
              list={unused}
              names={names}
            />
            <FilesPanel id="media-largest" title="Largest files" note="Recorded here, the site's own files included." empty="No files yet." list={largest && { files: largest }} names={names} />
          </div>
          {withoutAlt?.total === 0 ? null : (
            <FilesPanel
              id="media-without-alt"
              title="Images without alt text"
              note="Open an image to describe it for people who cannot see it. Newest first; the site's own images are left out."
              empty="Every uploaded image has alt text."
              list={withoutAlt}
              names={names}
            />
          )}
        </>
      )}
    </div>
  );
}

export default function MediaOverviewPage() {
  return (
    <Suspense fallback={<MediaOverviewSkeleton />}>
      <FreshState>
        <MediaOverviewContent />
      </FreshState>
    </Suspense>
  );
}
