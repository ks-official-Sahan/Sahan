"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Modal, Stack, TextInput } from "@mantine/core";

import { MEDIA_CONFIG, validateMediaFormat } from "@sahan-sac/media-kit/config";
import { uploadToMediaLibrary } from "@sahan-sac/media-kit/upload-client";

import Icon from "@/components/icons/Icon";
import { useMediaPages } from "@/components/admin/media/use-media-pages";
import { buttonVariants, fieldClass } from "@/components/admin/ui/styles";
import { registerUpload } from "@/lib/actions/media";
import { photoUrl } from "@/lib/image-loader.mjs";
import { cn } from "@/lib/utils";

export interface MediaPickerResult {
  mediaId: string;
  src: string;
  alt: string;
}

interface MediaPickerProps {
  onSelect: (result: MediaPickerResult) => void;
  /** VIDEO is for the library's `uploadOnly` button: a video has no place in content yet. */
  kind?: "IMAGE" | "DOCUMENT" | "VIDEO";
  required?: boolean;
  /** Button text, when "Choose image" does not say what the pick does. */
  label?: string;
  /**
   * Upload a new file only, with no library browsing. For places that just
   * add to the library (the media library header), where picking an existing
   * asset would have nothing to return it to.
   */
  uploadOnly?: boolean;
  /** The button is the page's main action. */
  primary?: boolean;
}

interface MediaItem extends MediaPickerResult {
  kind: "IMAGE" | "DOCUMENT";
  title: string | null;
  folder: string;
  width: number | null;
  height: number | null;
}

const LIMITS = { IMAGE: MEDIA_CONFIG.images, DOCUMENT: MEDIA_CONFIG.documents, VIDEO: MEDIA_CONFIG.videos } as const;

// Modal component for choosing or uploading media. Search and pagination stay
// server-side, so the browser never downloads the full library to filter it.
export function MediaPicker({ onSelect, kind = "IMAGE", required = false, uploadOnly = false, primary = false, label }: MediaPickerProps) {
  const [opened, setOpened] = useState(false);
  const [mode, setMode] = useState<"browse" | "upload">(uploadOnly ? "upload" : "browse");
  const [search, setSearch] = useState("");
  const [alt, setAlt] = useState("");
  const [selected, setSelected] = useState<MediaItem | null>(null);
  const [uploading, setUploading] = useState(false);
  const [actionError, setError] = useState<string | null>(null);
  // The accounts this upload may be sent to, and the chosen one; "" is Automatic.
  const [accounts, setAccounts] = useState<Array<{ id: string; name: string }>>([]);
  const [accountId, setAccountId] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { maxSizeMB, formats } = LIMITS[kind];
  const altRequired = kind === "IMAGE" || required;

  const pages = useMediaPages<MediaItem>(
    { kind, limit: "24", q: search.trim() || undefined },
    { enabled: opened && mode === "browse" }
  );
  const { items, nextCursor, loading, loadingMore, loadMore } = pages;
  const error = actionError ?? pages.error;

  useEffect(() => {
    if (!opened || mode !== "upload") return;
    const controller = new AbortController();
    fetch("/api/admin/uploads/accounts", { cache: "no-store", signal: controller.signal })
      .then(async (response) => (response.ok ? ((await response.json()) as { accounts: Array<{ id: string; name: string }> }).accounts : []))
      .then(setAccounts)
      // Without the names the upload still works: it stays Automatic.
      .catch(() => {});
    return () => controller.abort();
  }, [opened, mode]);

  // Every way out of the modal (cancel, choose, upload) resets it, so the next
  // open never starts with a stale search, selection or alt text.
  const close = useCallback(() => {
    setOpened(false);
    setMode(uploadOnly ? "upload" : "browse");
    setSearch("");
    setAlt("");
    setSelected(null);
    setAccountId("");
    setError(null);
  }, [uploadOnly]);

  const choose = useCallback(
    (result: MediaPickerResult) => {
      if (altRequired && !alt.trim()) {
        setError("Add alt text before choosing this image.");
        return;
      }
      onSelect({ ...result, alt: alt.trim() });
      close();
    },
    [alt, altRequired, close, onSelect]
  );

  const handleUpload = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.currentTarget.files?.[0];
      if (!file) return;
      if (!validateMediaFormat(file.name.split(".").pop() ?? "", kind)) {
        setError(`This file type cannot be uploaded here. Use ${formats.join(", ")}.`);
        event.currentTarget.value = "";
        return;
      }
      if (file.size > maxSizeMB * 1024 * 1024) {
        setError(`This file is larger than ${maxSizeMB} MB.`);
        event.currentTarget.value = "";
        return;
      }
      if (altRequired && !alt.trim()) {
        setError("Add alt text before uploading this image.");
        event.currentTarget.value = "";
        return;
      }

      setError(null);
      setUploading(true);
      try {
        const uploaded = await uploadToMediaLibrary(file, registerUpload, {
          fileName: file.name,
          ...(altRequired ? { alt: alt.trim() } : {}),
          ...(accountId ? { accountId } : {}),
        });
        if (!uploaded.ok) {
          setError(uploaded.error);
          return;
        }
        onSelect({ mediaId: uploaded.mediaId, src: uploaded.url, alt: alt.trim() });
        close();
      } finally {
        setUploading(false);
        if (fileInputRef.current) fileInputRef.current.value = "";
      }
    },
    [accountId, alt, altRequired, close, formats, kind, maxSizeMB, onSelect]
  );

  return (
    <>
      <button type="button" onClick={() => setOpened(true)} className={cn(primary ? buttonVariants.smallPrimary : buttonVariants.small, "gap-1.5")}>
        <Icon name="upload" className="size-4" />
        {label ?? `${uploadOnly ? "Upload" : "Choose"} ${kind.toLowerCase()}`}
      </button>

      <Modal
        opened={opened}
        onClose={close}
        title={`${uploadOnly ? "Upload" : "Select"} ${kind.toLowerCase()}`}
        size="lg"
        centered
      >
        <Stack gap="md">
          {error ? (
            <div role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
              {error}
            </div>
          ) : null}

          {uploadOnly ? null : (
            <div role="group" aria-label="Media source" className="flex gap-2">
              <button type="button" aria-pressed={mode === "browse"} className={cn(buttonVariants.small, mode === "browse" && "bg-muted")} onClick={() => setMode("browse")}>
                Browse
              </button>
              <button type="button" aria-pressed={mode === "upload"} className={cn(buttonVariants.small, mode === "upload" && "bg-muted")} onClick={() => setMode("upload")}>
                Upload
              </button>
            </div>
          )}

          {altRequired ? (
            <TextInput
              label="Alt text"
              description="Describe the image for people who cannot see it."
              value={alt}
              onChange={(event) => setAlt(event.currentTarget.value)}
              maxLength={500}
              required
              autoComplete="off"
            />
          ) : null}

          {mode === "browse" ? (
            <>
              <TextInput
                label="Search library"
                placeholder="Search by title, ID, alt text or folder"
                leftSection={<Icon name="magnifier" className="size-4" />}
                value={search}
                onChange={(event) => {
                  // A new search is a new result set: drop the old selection and its alt text.
                  setSearch(event.currentTarget.value);
                  setSelected(null);
                  setAlt("");
                }}
              />
              {loading ? <p role="status" aria-live="polite" className="text-sm text-muted-foreground">Loading media…</p> : null}
              {!loading && items.length === 0 ? <p className="text-sm text-muted-foreground">No media matches this search.</p> : null}
              <div className="grid grid-cols-2 gap-3 s640:grid-cols-3">
                {items.map((item) => (
                  <button
                    key={item.mediaId}
                    type="button"
                    onClick={() => {
                      setSelected(item);
                      setAlt(item.alt || "");
                      setError(null);
                    }}
                    aria-pressed={selected?.mediaId === item.mediaId}
                    className="overflow-hidden rounded-xl border border-border bg-card p-2 text-left transition-colors duration-150 hover:bg-muted/40 aria-pressed:border-primary aria-pressed:ring-2 aria-pressed:ring-primary/40"
                  >
                    {item.kind === "IMAGE" ? (
                      // eslint-disable-next-line @next/next/no-img-element -- admin thumbnail of a Cloudinary/LOCAL asset
                      <img src={photoUrl(item.src, 480)} alt="" loading="lazy" className="h-[92px] w-full rounded-md object-cover" />
                    ) : (
                      <span className="flex h-[92px] items-center justify-center rounded-md bg-muted/50">
                        <Icon name="file-description" className="size-7" />
                      </span>
                    )}
                    <span className="mt-2 block truncate text-sm font-medium">{item.title || item.mediaId}</span>
                    <span className="block truncate text-xs text-muted-foreground">{item.folder}</span>
                  </button>
                ))}
              </div>
              {nextCursor ? (
                <div className="flex justify-center">
                  <button type="button" className={buttonVariants.small} onClick={() => void loadMore()} disabled={loadingMore}>
                    {loadingMore ? "Loading..." : "Load more"}
                  </button>
                </div>
              ) : null}
              {selected ? (
                <div>
                  <button type="button" className={buttonVariants.primary} onClick={() => choose(selected)} disabled={altRequired && !alt.trim()}>
                    Use selected {kind.toLowerCase()}
                  </button>
                </div>
              ) : null}
            </>
          ) : (
            <>
              {accounts.length > 1 ? (
                <label className="block text-sm font-medium">
                  Media account
                  <select value={accountId} onChange={(event) => setAccountId(event.currentTarget.value)} disabled={uploading} className={cn(fieldClass, "mt-1.5 font-normal")}>
                    <option value="">Automatic</option>
                    {accounts.map((account) => (
                      <option key={account.id} value={account.id}>
                        {account.name}
                      </option>
                    ))}
                  </select>
                  <span className="mt-1.5 block text-xs font-normal text-muted-foreground">
                    {accountId ? "The file goes to this account, or the upload stops with the reason." : "The first account with room takes the file."}
                  </span>
                </label>
              ) : null}
              <input
                ref={fileInputRef}
                type="file"
                accept={formats.map((format) => `.${format}`).join(",")}
                onChange={handleUpload}
                disabled={uploading}
                aria-label={`Upload ${kind.toLowerCase()}`}
              />
              <p className="text-xs text-muted-foreground">Formats: {formats.join(", ")} • Max {maxSizeMB} MB</p>
              {uploading ? <p role="status" aria-live="polite" className="text-sm">{kind === "VIDEO" ? "Uploading… A large video can take a few minutes. Keep this page open." : "Uploading…"}</p> : null}
            </>
          )}
        </Stack>
      </Modal>
    </>
  );
}
