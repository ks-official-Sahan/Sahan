"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Textarea, TextInput } from "@mantine/core";

import Icon from "@/components/icons/Icon";
import { buttonVariants } from "@/components/admin/ui/styles";
import { deleteMedia, updateMedia } from "@/lib/actions/media";
import { confirmAction } from "@/components/admin/ui/ConfirmDialog";
import { toast } from "@/lib/admin/toast";

export default function MediaDetailsForm({
  mediaId,
  altRequired,
  initialAlt,
  initialTitle,
  initialTags,
  canEdit,
  canDelete,
}: {
  mediaId: string;
  /** An uploaded image needs alt text; other files, and the site's own images, do not. */
  altRequired: boolean;
  initialAlt: string;
  initialTitle: string;
  initialTags: string[];
  canEdit: boolean;
  canDelete: boolean;
}) {
  const router = useRouter();
  const [alt, setAlt] = useState(initialAlt);
  const [title, setTitle] = useState(initialTitle);
  const [tags, setTags] = useState(initialTags.join(", "));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const result = await updateMedia(mediaId, alt, title || null, tags.split(",").map((tag) => tag.trim()).filter(Boolean));
      if (!result.ok) {
        setError(result.error || "Could not save media details.");
        return;
      }
      setMessage("Media details saved.");
      router.refresh();
    } catch {
      setError("Could not save media details. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!(await confirmAction("Delete this media permanently? This cannot be undone.", "Delete media"))) return;
    setBusy(true);
    setError(null);
    try {
      const result = await deleteMedia(mediaId);
      if (!result.ok) {
        setError(result.error || "Could not delete media.");
        return;
      }
      if (result.warning) toast.info(result.warning);
      router.push("/admin/media/library");
      router.refresh();
    } catch {
      setError("Could not delete media. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {error ? (
        <div role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}
      {message ? (
        <div role="status" aria-live="polite" className="rounded-xl border border-success/40 bg-success/10 px-4 py-3 text-sm text-success">
          {message}
        </div>
      ) : null}
      {altRequired && !initialAlt.trim() ? (
        <div role="status" className="rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          <p className="font-semibold">No alt text yet</p>
          <p className="mt-1">Screen readers skip this image until it has alt text. Describe it below and save.</p>
        </div>
      ) : null}
      <form onSubmit={save} className="space-y-4">
        <Textarea
          label="Alt text"
          description={altRequired ? "Required for images. Describe the image in context." : "Optional description for this file."}
          value={alt}
          onChange={(event) => setAlt(event.currentTarget.value)}
          maxLength={500}
          required={altRequired}
          readOnly={!canEdit}
          minRows={3}
        />
        <TextInput label="Title" value={title} onChange={(event) => setTitle(event.currentTarget.value)} maxLength={200} readOnly={!canEdit} />
        <TextInput label="Tags" description="Comma separated" value={tags} onChange={(event) => setTags(event.currentTarget.value)} readOnly={!canEdit} />
        {canEdit ? (
          <div>
            <button type="submit" className={buttonVariants.primary} disabled={busy}>
              <Icon name="save" className="size-4" />
              {busy ? "Saving..." : "Save details"}
            </button>
          </div>
        ) : null}
      </form>
      {canDelete ? (
        <div className="border-t border-border pt-5">
          <button type="button" className={buttonVariants.smallDanger} onClick={() => void remove()} disabled={busy}>
            <Icon name="trash" className="size-4" />
            {busy ? "Deleting..." : "Delete media"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
