"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Select, TextInput } from "@mantine/core";

import Icon from "@/components/icons/Icon";
import FileTile from "@/components/admin/media/FileTile";
import { MediaPicker } from "@/components/admin/media/MediaPicker";
import MoveChosen, { type StepUpState } from "@/components/admin/media/moves/MoveChosen";
import SyncSiteFiles from "@/components/admin/media/SyncSiteFiles";
import { useMediaPages } from "@/components/admin/media/use-media-pages";
import EmptyState from "@/components/admin/ui/EmptyState";
import { TilesSkeleton } from "@/components/admin/ui/Skeleton";
import { buttonVariants, tableCheckClass, tileGridClass } from "@/components/admin/ui/styles";
import type { MediaKind, MediaOrigin } from "@/lib/data/media";
import { MAX_CHOSEN } from "@/lib/data/media-moves";
import { photoUrl } from "@/lib/image-loader.mjs";
import type { AccountOption } from "@/lib/media/account-options";
import { KIND_LABEL, librarySearch, ORIGIN_LABEL, readLibraryParams, type LibraryParams } from "@/lib/media/library-params";
import { cn } from "@/lib/utils";

interface MediaItem {
  mediaId: string;
  src: string;
  kind: MediaKind;
  alt: string;
  title: string | null;
  folder: string;
  width: number | null;
  height: number | null;
  accountId: string | null;
}

/** What to call a file: its title, or the last part of its address. */
const nameOf = (asset: MediaItem) => asset.title?.trim() || asset.src.split(/[?#]/)[0]!.split("/").pop() || asset.mediaId;

const SEARCH_DEBOUNCE_MS = 300;

/** A Select cannot hold an empty value, so "no filter" has one of its own. No kind, origin or account id has this form. */
const ANY = "*";
const KINDS = [
  { value: ANY, label: "All media" },
  { value: "IMAGE", label: "Images" },
  { value: "VIDEO", label: "Videos" },
  { value: "AUDIO", label: "Audio" },
  { value: "DOCUMENT", label: "Documents" },
];
const ORIGINS = [{ value: ANY, label: "All origins" }, ...Object.entries(ORIGIN_LABEL).map(([value, label]) => ({ value, label }))];

const filterClass = "min-w-0 flex-1 basis-40 s640:max-w-56";

// The address is the filters' only state, so a view can be linked and Back
// works. Next syncs pushState and replaceState into useSearchParams without a
// server round trip (as in BlogListClient).
function navigate(params: LibraryParams, mode: "push" | "replace") {
  const search = librarySearch(params);
  const url = search ? `?${search}` : window.location.pathname;
  if (mode === "push") window.history.pushState(null, "", url);
  else window.history.replaceState(null, "", url);
}

export default function MediaLibrary({ accounts, canUpload, canSync, moveStepUp }: { accounts: AccountOption[]; canUpload: boolean; canSync: boolean; /** Null when this person cannot move files. */ moveStepUp: StepUpState | null }) {
  const searchParams = useSearchParams();
  const params = useMemo(() => readLibraryParams(searchParams).params, [searchParams]);
  const [refreshKey, setRefreshKey] = useState(0);
  // The files to move, or null while nothing is being selected. It outlives a change of filters.
  const [picked, setPicked] = useState<string[] | null>(null);
  // `seen` is the address's search the field last answered to, `sent` one this
  // page is putting there itself. A search that arrives any other way (Back,
  // Forward) fills the field; its own never overwrites what was typed since.
  const [search, setSearch] = useState(params.q);
  const [seen, setSeen] = useState(params.q);
  const [sent, setSent] = useState<string | null>(null);
  if (params.q !== seen) {
    setSeen(params.q);
    setSent(null);
    if (params.q !== sent) setSearch(params.q);
  }

  const { items, nextCursor, loading, loadingMore, error, loadMore } = useMediaPages<MediaItem>(
    { limit: "24", q: params.q, kind: params.kind, origin: params.origin, account: params.account },
    { refreshKey }
  );

  // Typing replaces the history entry once it pauses: no Back step per key.
  useEffect(() => {
    const q = search.trim();
    if (q === params.q) return;
    const timer = setTimeout(() => {
      setSent(q);
      navigate({ ...params, q }, "replace");
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [search, params]);

  const names = useMemo(() => new Map(accounts.map(({ id, name }) => [id, name])), [accounts]);
  // An account the address names but no file or setup does still shows as the current choice.
  const accountChoices = [
    { value: ANY, label: "All accounts" },
    ...accounts.map(({ id, name }) => ({ value: id, label: name })),
    ...(params.account && !names.has(params.account) ? [{ value: params.account, label: params.account }] : []),
  ];

  const filter = (change: Partial<LibraryParams>) => {
    const q = search.trim();
    if (q !== params.q) setSent(q);
    navigate({ ...params, q, ...change }, "push");
  };
  const clear = () => {
    setSearch("");
    navigate({ q: "", kind: undefined, origin: undefined, account: undefined }, "push");
  };
  const chosen = (value: string | null) => (value && value !== ANY ? value : undefined);
  const refresh = () => setRefreshKey((value) => value + 1);
  const filtered = librarySearch(params) !== "";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-3">
        <TextInput
          label="Search media"
          placeholder="Title, ID, alt text or folder"
          leftSection={<Icon name="magnifier" className="size-4" />}
          value={search}
          onChange={(event) => setSearch(event.currentTarget.value)}
          maxLength={100}
          className="min-w-0 flex-1 basis-56"
        />
        <Select label="Account" value={params.account ?? ANY} onChange={(value) => filter({ account: chosen(value) })} data={accountChoices} allowDeselect={false} className={filterClass} />
        <Select label="Kind" value={params.kind ?? ANY} onChange={(value) => filter({ kind: chosen(value) as MediaKind | undefined })} data={KINDS} allowDeselect={false} className={filterClass} />
        <Select label="Origin" value={params.origin ?? ANY} onChange={(value) => filter({ origin: chosen(value) as MediaOrigin | undefined })} data={ORIGINS} allowDeselect={false} className={filterClass} />
      </div>
      {canUpload || canSync || moveStepUp ? (
        <div className="flex flex-wrap items-center gap-2">
          {canUpload ? (
            <>
              <MediaPicker kind="IMAGE" uploadOnly primary onSelect={refresh} />
              <MediaPicker kind="VIDEO" uploadOnly onSelect={refresh} />
              <MediaPicker kind="DOCUMENT" uploadOnly onSelect={refresh} />
            </>
          ) : null}
          {canSync ? <SyncSiteFiles onSynced={refresh} /> : null}
          {moveStepUp ? (
            <button type="button" className={buttonVariants.small} onClick={() => setPicked(picked ? null : [])}>
              {picked ? "Stop selecting" : "Select files to move"}
            </button>
          ) : null}
        </div>
      ) : null}
      {moveStepUp && picked ? <MoveChosen chosen={picked} accounts={accounts} stepUp={moveStepUp} /> : null}

      {error ? (
        <div role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}
      <p aria-live="polite" className={items.length > 0 && !loading ? "text-sm tabular-nums text-muted-foreground" : "sr-only"}>
        {loading ? "Loading media…" : items.length > 0 ? `${items.length} file${items.length === 1 ? "" : "s"} shown${nextCursor ? ", more below" : ""}.` : ""}
      </p>
      {loading && items.length === 0 ? <TilesSkeleton /> : null}

      {!loading && !error && items.length === 0 ? (
        <EmptyState
          title={filtered ? "No media matches these filters" : "No media yet"}
          description={filtered ? "Try another word, or clear the filters." : "Files you upload appear here."}
          action={
            filtered ? (
              <button type="button" className={buttonVariants.small} onClick={clear}>
                Clear filters
              </button>
            ) : undefined
          }
        />
      ) : (
        <div
          // The old results stay, dimmed, until the new ones arrive.
          className={cn(tileGridClass, "transition-opacity duration-150", loading && "opacity-50")}
          aria-busy={loading}
        >
          {items.map((asset) => (
            <div key={asset.mediaId} className="relative grid">
              <Link
                href={`/admin/media/${asset.mediaId}`}
                className="group overflow-hidden rounded-xl border border-border bg-card transition-colors duration-150 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {asset.kind === "IMAGE" ? (
                  // eslint-disable-next-line @next/next/no-img-element -- admin thumbnail of a Cloudinary/LOCAL asset
                  <img src={photoUrl(asset.src, 480)} alt="" loading="lazy" className="aspect-[4/3] w-full object-cover" />
                ) : (
                  <FileTile kind={asset.kind} className="aspect-[4/3]" />
                )}
                <span className="block space-y-1 p-3">
                  <span className="block truncate text-sm font-medium">{nameOf(asset)}</span>
                  <span className="flex items-center justify-between gap-2 text-xs text-muted-foreground tabular-nums">
                    <span className="truncate">{asset.folder}</span>
                    <span className="shrink-0">{asset.width && asset.height ? `${asset.width} × ${asset.height}` : KIND_LABEL[asset.kind]}</span>
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    <span className="sr-only">Account: </span>
                    {asset.accountId ? (names.get(asset.accountId) ?? asset.accountId) : "On this site"}
                  </span>
                </span>
              </Link>
              {picked && asset.accountId ? (
                <label className="absolute left-2 top-2 grid size-11 cursor-pointer place-items-center rounded-lg border border-border bg-card">
                  <input
                    type="checkbox"
                    className={tableCheckClass}
                    aria-label={`Select ${nameOf(asset)}`}
                    checked={picked.includes(asset.mediaId)}
                    disabled={picked.length >= MAX_CHOSEN && !picked.includes(asset.mediaId)}
                    onChange={(event) => {
                      const on = event.currentTarget.checked;
                      setPicked((current) => [...(current ?? []).filter((each) => each !== asset.mediaId), ...(on ? [asset.mediaId] : [])]);
                    }}
                  />
                </label>
              ) : null}
            </div>
          ))}
        </div>
      )}

      {nextCursor ? (
        <div className="flex justify-center">
          <button type="button" className={buttonVariants.secondary} onClick={() => void loadMore()} disabled={loadingMore}>
            {loadingMore ? "Loading…" : "Load more"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
