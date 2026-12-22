import { sourceKey, type PostSourceKind, type PostSourceRef, type SourceOption, type SourcesPreview } from "@sahan-sac/blog-kit/sources";

// What the picker holds. Pure, so its rules are tested without a browser.

export interface SourceSelection {
  chosen: SourceOption[];
  /** The preview of exactly `chosen`, or null while it is loading or failed. */
  preview: SourcesPreview | null;
  /** Names of items the server dropped, to tell the writer. */
  dropped: string[];
}

export const NO_SOURCES: SourceSelection = { chosen: [], preview: null, dropped: [] };

/** True while the writer has not seen the text of what they chose, so nothing may be sent. */
export const previewPending = (selection: SourceSelection): boolean => selection.chosen.length > 0 && !selection.preview;

/** Takes a preview from the server: dropped items leave the selection and are named. */
export function withPreview(selection: SourceSelection, preview: SourcesPreview): SourceSelection {
  const gone = new Set(preview.dropped.map(sourceKey));
  return {
    chosen: selection.chosen.filter((item) => !gone.has(sourceKey(item))),
    preview,
    dropped: selection.chosen.filter((item) => gone.has(sourceKey(item))).map((item) => item.label),
  };
}

export const refsOf = (selection: SourceSelection): PostSourceRef[] => selection.chosen.map(({ kind, id }) => ({ kind, id }));

/** The request fields for the chosen sources: none, or their refs with the digest of what was previewed. */
export function sourcesBody(selection: SourceSelection): { sources?: PostSourceRef[]; sourcesDigest?: string } {
  if (!selection.chosen.length) return {};
  return { sources: refsOf(selection), sourcesDigest: selection.preview?.digest };
}

/** The picker's rows: every word of the search must be in the name or the short line. */
export function filterOptions(options: readonly SourceOption[], search: string, kind: PostSourceKind | ""): SourceOption[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return options.filter((option) => {
    if (kind && option.kind !== kind) return false;
    const text = `${option.label} ${option.detail ?? ""}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}
