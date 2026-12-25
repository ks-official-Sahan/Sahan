"use client";

import Link from "next/link";
import { useState } from "react";
import { Select, TextInput } from "@mantine/core";

import { cloudinaryImageUrl } from "@sahan-sac/media-kit/delivery";

import Icon from "@/components/icons/Icon";
import { MediaPicker } from "@/components/admin/media/MediaPicker";
import { useMediaPages } from "@/components/admin/media/use-media-pages";
import EmptyState from "@/components/admin/ui/EmptyState";
import { badgeClass, buttonVariants } from "@/components/admin/ui/styles";

type MediaKind = "IMAGE" | "VIDEO" | "DOCUMENT";
interface MediaItem {
  mediaId: string;
  src: string;
  kind: MediaKind;
  alt: string;
  title: string | null;
  folder: string;
  width: number | null;
  height: number | null;
}

export default function MediaLibrary({ canUpload }: { canUpload: boolean }) {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<"ALL" | MediaKind>("ALL");
  const [refreshKey, setRefreshKey] = useState(0);
  const { items, nextCursor, loading, loadingMore, error, loadMore } = useMediaPages<MediaItem>(
    { limit: "24", q: query.trim() || undefined, kind: kind === "ALL" ? undefined : kind },
    { refreshKey }
  );

  const afterUpload = () => setRefreshKey((value) => value + 1);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-1 basis-full flex-wrap items-end gap-3 lg:basis-0">
          <TextInput
            label="Search media"
            placeholder="Title, ID, alt text or folder"
            leftSection={<Icon name="magnifier" className="size-4" />}
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            className="min-w-0 flex-1 basis-56"
          />
          <Select
            label="Kind"
            value={kind}
            onChange={(value) => setKind((value as "ALL" | MediaKind) || "ALL")}
            data={[
              { value: "ALL", label: "All media" },
              { value: "IMAGE", label: "Images" },
              { value: "VIDEO", label: "Videos" },
              { value: "DOCUMENT", label: "Documents" },
            ]}
            className="min-w-0 flex-1 basis-40 s640:flex-none"
          />
        </div>
        {canUpload ? (
          <div className="flex flex-wrap gap-2">
            <MediaPicker kind="IMAGE" uploadOnly onSelect={afterUpload} />
            <MediaPicker kind="DOCUMENT" uploadOnly onSelect={afterUpload} />
          </div>
        ) : null}
      </div>

      {error ? (
        <div role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}
      {loading ? (
        <p role="status" aria-live="polite" className="text-sm text-muted-foreground">
          Loading media…
        </p>
      ) : null}

      {!loading && items.length === 0 ? (
        <EmptyState title="No media matches this search" description="Try another word, or clear the kind filter." />
      ) : (
        <div
          className="grid grid-cols-2 gap-4 s640:grid-cols-3 lg:grid-cols-4 [@media(min-width:1280px)]:grid-cols-5"
          aria-busy={loading}
        >
          {items.map((asset) => (
            <Link
              key={asset.mediaId}
              href={`/admin/media/${asset.mediaId}`}
              className="group overflow-hidden rounded-xl border border-border bg-card transition-colors duration-150 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {asset.kind === "IMAGE" ? (
                // eslint-disable-next-line @next/next/no-img-element -- admin thumbnail of a Cloudinary/LOCAL asset
                <img src={cloudinaryImageUrl(asset.src, { width: 480 })} alt="" loading="lazy" className="aspect-[4/3] w-full object-cover" />
              ) : (
                <span className="flex aspect-[4/3] items-center justify-center bg-muted/40">
                  <span className={badgeClass}>{asset.kind}</span>
                </span>
              )}
              <span className="block space-y-1 p-3">
                <span className="block truncate text-sm font-medium">{asset.title || asset.mediaId}</span>
                <span className="flex items-center justify-between gap-2 text-xs text-muted-foreground tabular-nums">
                  <span className="truncate">{asset.folder}</span>
                  <span className="shrink-0">{asset.width && asset.height ? `${asset.width} × ${asset.height}` : asset.kind}</span>
                </span>
              </span>
            </Link>
          ))}
        </div>
      )}

      {nextCursor ? (
        <div className="flex justify-center">
          <button type="button" className={buttonVariants.secondary} onClick={() => void loadMore()} disabled={loadingMore}>
            {loadingMore ? "Loading..." : "Load more"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
