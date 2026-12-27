import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";

import FileTile from "@/components/admin/media/FileTile";
import MediaDetailsForm from "@/components/admin/media/MediaDetailsForm";
import Notice from "@/components/admin/ui/Notice";
import PageHeader from "@/components/admin/ui/PageHeader";
import { badgeClass, cardClass } from "@/components/admin/ui/styles";
import { formatDateTime } from "@/lib/admin/format";
import { getOptionalUser, hasPermission } from "@/lib/auth/dal";
import { repos } from "@/lib/data";
import { photoUrl } from "@/lib/image-loader.mjs";
import { mediaAccountOptions } from "@/lib/media/account-options-now";
import { KIND_LABEL } from "@/lib/media/library-params";
import { formatBytes } from "@/lib/media/overview";
import FreshState from "@/components/admin/ui/FreshState";
import MediaDetailSkeleton from "./skeleton";

export const metadata: Metadata = {
  title: "Media Details",
  robots: "noindex",
};

async function MediaDetailPageContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getOptionalUser();
  if (!user || user.mustChangePassword || !hasPermission(user, "viewMedia")) return notFound();

  const [asset, accounts] = await Promise.all([repos.media.findWithUsages(id), mediaAccountOptions()]);
  if (!asset) return notFound();

  const canEdit = hasPermission(user, "uploadMedia");
  const siteFile = asset.origin === "SITE";
  const canDelete = !siteFile && asset.usages.length === 0 && hasPermission(user, "deleteMedia");

  const title = asset.title || asset.publicId || "Media";

  const facts: Array<[string, ReactNode]> = [
    ["Kind", <span key="kind" className={badgeClass}>{KIND_LABEL[asset.kind]}</span>],
    ["Account", asset.provider === "LOCAL" ? "On this site" : (accounts.find((account) => account.id === asset.accountId)?.name ?? asset.accountId)],
    ["Origin", siteFile ? "Site file" : "Upload"],
    ["Folder", asset.folder],
    ["Size", formatBytes(asset.sizeBytes)],
    ...(asset.width && asset.height ? [["Dimensions", `${asset.width} × ${asset.height}`] as [string, ReactNode]] : []),
    ["Provider", asset.provider],
    ["Created", formatDateTime(asset.createdAt)],
  ];

  return (
    <div className="space-y-8">
      <PageHeader
        title={title}
        back={{ href: "/admin/media/library", label: "Library" }}
      />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          {asset.kind === "IMAGE" && asset.url ? (
            <div className={`${cardClass} overflow-hidden p-0`}>
              {/* eslint-disable-next-line @next/next/no-img-element -- admin preview of a Cloudinary/LOCAL asset */}
              <img
                src={photoUrl(asset.url, 960)}
                alt={asset.alt || asset.title || asset.publicId || "Uploaded image"}
                className="max-h-[28rem] w-full bg-muted/40 object-contain"
              />
            </div>
          ) : asset.kind === "VIDEO" ? (
            <div className={`${cardClass} overflow-hidden p-0`}>
              <video controls playsInline preload="metadata" src={asset.url} aria-label={title} className="aspect-video w-full bg-muted/40" />
            </div>
          ) : asset.kind === "AUDIO" ? (
            <div className={cardClass}>
              <audio controls preload="metadata" src={asset.url} aria-label={title} className="w-full" />
            </div>
          ) : asset.kind !== "IMAGE" ? (
            <div className={`${cardClass} overflow-hidden p-0`}>
              <FileTile kind={asset.kind} className="aspect-video" />
            </div>
          ) : null}

          <section className={cardClass} aria-labelledby="media-facts-heading">
            <h2 id="media-facts-heading" className="text-base font-semibold">
              Details
            </h2>
            <dl className="mt-4 divide-y divide-border text-sm">
              {facts.map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-4 py-2.5">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="min-w-0 text-right tabular-nums [overflow-wrap:anywhere]">{value}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>

        <div className="space-y-6">
          {siteFile ? (
            <Notice tone="warning" title={<p className="font-semibold">Part of the site</p>}>
              <p>The site&apos;s code refers to this file by its address, so it cannot be deleted. Its title, alt text and tags only change how it is listed here.</p>
            </Notice>
          ) : null}
          {asset.usages.length > 0 ? (
            <div role="status" className="rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
              <p className="font-semibold">In use</p>
              <p className="mt-1">
                This media is referenced in {asset.usages.length} place{asset.usages.length === 1 ? "" : "s"}
                {siteFile ? "." : "; remove those references before deleting it."}
              </p>
              <p className="mt-3 font-semibold">Used by</p>
              <ul className="mt-1 list-disc space-y-1 pl-5">
                {asset.usages.slice(0, 5).map((usage) => (
                  <li key={usage.id}>
                    {usage.entityType} ({usage.field})
                  </li>
                ))}
                {asset.usages.length > 5 ? <li>{asset.usages.length - 5} more</li> : null}
              </ul>
            </div>
          ) : null}

          <section className={cardClass} aria-labelledby="media-edit-heading">
            <h2 id="media-edit-heading" className="mb-5 text-base font-semibold">
              Edit details
            </h2>
            <MediaDetailsForm
              mediaId={asset.id}
              altRequired={asset.kind === "IMAGE" && !siteFile}
              initialAlt={asset.alt || ""}
              initialTitle={asset.title || ""}
              initialTags={asset.tags}
              canEdit={canEdit}
              canDelete={canDelete}
            />
          </section>
        </div>
      </div>
    </div>
  );
}

export default function MediaDetailPage(props: Parameters<typeof MediaDetailPageContent>[0]) {
  return (
    <Suspense fallback={<MediaDetailSkeleton />}>
      <FreshState>
        <MediaDetailPageContent {...props} />
      </FreshState>
    </Suspense>
  );
}
