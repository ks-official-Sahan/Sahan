"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";

import { MediaPicker } from "@/components/admin/media/MediaPicker";
import { useActionResult } from "@/components/admin/ui/ActionForm";
import { buttonVariants, fieldClass } from "@/components/admin/ui/styles";
import { MAX_PROJECT_GALLERY } from "@/lib/collections/project-media";
import { toJsonField } from "@/lib/forms/array-fields";
import { cn } from "@/lib/utils";
import type { ProjectImage } from "@/types/project";

import { focusDirectionAfterMove, rowToFocusAfterRemove, swapItems } from "./gallery-order";

// Add/replace/remove/reorder editor for Project.gallery (Json: ProjectImage[]),
// the extra images shown under "Screens" on the public project page. Mirrors
// state into one hidden JSON input, like ProjectLinksField; always sent, so
// an emptied gallery is saved as empty (lib/actions/works.ts).
export default function ProjectGalleryField({
  name,
  images,
  onChange,
}: {
  name: string;
  images: ProjectImage[];
  onChange: (images: ProjectImage[]) => void;
}) {
  const groupId = useId();
  const formError = useActionResult().fieldErrors?.[name];
  const full = images.length >= MAX_PROJECT_GALLERY;
  const rootRef = useRef<HTMLDivElement>(null);
  // Row keys live beside `images` and move with it, so a row keeps its DOM and
  // focus when its image moves. The same image can appear twice, so keys are not the src.
  const nextKey = useRef(images.length);
  const [keys, setKeys] = useState(() => images.map((_, i) => i));
  const [focus, setFocus] = useState<{ index: number; control: "up" | "down" | "remove" | "add" } | null>(null);

  // Runs after the render that the focus request caused, so the target row exists.
  useLayoutEffect(() => {
    if (!focus) return;
    const selector = focus.control === "add" ? "[data-add] button" : `[data-row="${focus.index}"] [data-control="${focus.control}"]`;
    rootRef.current?.querySelector<HTMLButtonElement>(selector)?.focus();
  }, [focus]);

  function update(index: number, patch: Partial<ProjectImage>) {
    onChange(images.map((image, i) => (i === index ? { ...image, ...patch } : image)));
  }

  function move(index: number, target: number) {
    if (target < 0 || target >= images.length) return;
    setKeys(swapItems(keys, index, target));
    onChange(swapItems(images, index, target));
    setFocus({ index: target, control: focusDirectionAfterMove(images.length, target, target > index ? "down" : "up") });
  }

  function remove(index: number) {
    const next = images.filter((_, i) => i !== index);
    const row = rowToFocusAfterRemove(next.length, index);
    setKeys(keys.filter((_, i) => i !== index));
    onChange(next);
    setFocus(row === null ? { index: 0, control: "add" } : { index: row, control: "remove" });
  }

  return (
    <div ref={rootRef}>
      <input type="hidden" name={name} value={toJsonField(images)} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span id={`${groupId}-label`} className="text-sm font-medium">
          Extra images
        </span>
        <span className="text-xs tabular-nums text-muted-foreground">
          {images.length} of {MAX_PROJECT_GALLERY}
        </span>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">Shown in order under “Screens” on the project page.</p>
      {formError ? (
        <p role="alert" className="mt-1 text-xs text-destructive">
          {formError}
        </p>
      ) : null}

      {images.length > 0 ? (
        <ul aria-labelledby={`${groupId}-label`} className="mt-3 space-y-3">
          {images.map((image, index) => {
            const rowId = `${groupId}-${keys[index]}`;
            const label = image.alt || `image ${index + 1}`;
            return (
              <li key={keys[index]} data-row={index} className="flex flex-wrap items-start gap-3 rounded-xl border border-border p-3">
                {/* Admin-only preview of a media-library URL; next/image would need every upload host allowlisted. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={image.src} alt="" className="h-20 w-32 shrink-0 rounded-lg border border-border bg-muted/40 object-cover" />
                <div className="min-w-48 flex-1">
                  <label htmlFor={`${rowId}-alt`} className="text-xs font-medium text-muted-foreground">
                    Alt text
                  </label>
                  <input
                    id={`${rowId}-alt`}
                    value={image.alt}
                    onChange={(event) => update(index, { alt: event.target.value })}
                    className={cn(fieldClass, "mt-1")}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2 self-end">
                  <button
                    type="button"
                    data-control="up"
                    onClick={() => move(index, index - 1)}
                    disabled={index === 0}
                    aria-label={`Move ${label} up`}
                    className={buttonVariants.small}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    data-control="down"
                    onClick={() => move(index, index + 1)}
                    disabled={index === images.length - 1}
                    aria-label={`Move ${label} down`}
                    className={buttonVariants.small}
                  >
                    ↓
                  </button>
                  <MediaPicker
                    label="Replace"
                    onSelect={(result) => update(index, { src: result.src, mediaId: result.mediaId, alt: result.alt })}
                  />
                  <button
                    type="button"
                    data-control="remove"
                    onClick={() => remove(index)}
                    aria-label={`Remove ${label}`}
                    className={buttonVariants.smallDanger}
                  >
                    Remove
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-2 text-xs text-muted-foreground">No extra images yet.</p>
      )}

      <div className="mt-3" data-add>
        {full ? (
          <p className="text-xs text-muted-foreground">Remove one to add another.</p>
        ) : (
          <MediaPicker
            label="Add image"
            onSelect={(result) => {
              setKeys([...keys, nextKey.current++]);
              onChange([...images, { src: result.src, mediaId: result.mediaId, alt: result.alt }]);
            }}
          />
        )}
      </div>
    </div>
  );
}
