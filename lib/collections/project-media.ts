// Which media-library assets a project points at. No server imports: the
// form reads the gallery limit, the actions read the references.

/** Extra images a project page can carry on top of its cover. */
export const MAX_PROJECT_GALLERY = 12;

export interface ProjectMediaRef {
  /** The form field (and MediaUsage.field) the reference came from. */
  field: "image" | "gallery";
  mediaId: string;
  src: string;
}

function ref(field: ProjectMediaRef["field"], value: unknown): ProjectMediaRef[] {
  if (typeof value !== "object" || value === null) return [];
  const { mediaId, src } = value as { mediaId?: unknown; src?: unknown };
  return typeof mediaId === "string" && mediaId ? [{ field, mediaId, src: typeof src === "string" ? src : "" }] : [];
}

/**
 * Library references in a project's cover and gallery columns. Both are stored
 * JSON, so anything malformed or typed in by hand (no mediaId) is skipped.
 */
export function projectMediaRefs(image: unknown, gallery: unknown): ProjectMediaRef[] {
  return [...ref("image", image), ...(Array.isArray(gallery) ? gallery.flatMap((item) => ref("gallery", item)) : [])];
}
