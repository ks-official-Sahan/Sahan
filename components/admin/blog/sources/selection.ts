import { isPrivateSourceKind, sourceKey, type PostSourceKind, type PostSourceRef, type SourceOption, type SourcesPreview } from "@sahan-sac/blog-kit/sources";

// What the picker holds. Pure, so its rules are tested without a browser.

export interface SourceSelection {
  chosen: SourceOption[];
  /** The preview of exactly `chosen`, or null while it is loading or failed. */
  preview: SourcesPreview | null;
  /** Names of items the server dropped, to tell the writer. */
  dropped: string[];
  /** A developer's own wording of private sources, by sourceKey. Kept only here, and sent again with every step. */
  edits?: Readonly<Record<string, string>>;
  /** The developer confirmed the private text in this exact preview. */
  confirmed?: boolean;
}

export const NO_SOURCES: SourceSelection = { chosen: [], preview: null, dropped: [] };

/** The saved sources this user may see. */
export const seenRefs = (sources: ReadonlyArray<PostSourceRef | { kind: "private" }>): PostSourceRef[] => sources.filter((ref): ref is PostSourceRef => "id" in ref);

/** Sources saved with a post. Their names come with their preview. */
export const savedSelection = (refs: readonly PostSourceRef[]): SourceSelection => ({ ...NO_SOURCES, chosen: refs.map((ref) => ({ ...ref, label: "A saved source" })) });

/** The server's own list for a saved post: it can hold a private source that this page left out. */
export const sentSelection = (selection: SourceSelection, preview: SourcesPreview): SourceSelection =>
  withPreview({ ...selection, chosen: [...preview.items, ...preview.dropped].map(({ kind, id }) => selection.chosen.find((item) => item.kind === kind && item.id === id) ?? { kind, id, label: "A saved source" }) }, preview);

export const hasPrivate = (selection: SourceSelection): boolean => selection.chosen.some((option) => isPrivateSourceKind(option.kind));

/** True while the writer has not seen the text of what they chose, or not confirmed private text, so nothing may be sent. */
export const previewPending = (selection: SourceSelection): boolean =>
  selection.chosen.length > 0 && (!selection.preview || (hasPrivate(selection) && !selection.confirmed));

/** The edits of what is still chosen, as the server takes them. */
export function editsOf({ chosen, edits = {} }: SourceSelection) {
  return chosen.flatMap(({ kind, id }) => {
    const text = edits[sourceKey({ kind, id })];
    return isPrivateSourceKind(kind) && text !== undefined ? [{ kind, id, text }] : [];
  });
}

/** What a writing step sends to confirm its sources: the digest of the preview, and the edits it was made with. */
export const confirmationOf = (selection: SourceSelection) =>
  selection.preview && !previewPending(selection) ? { digest: selection.preview.digest, edits: editsOf(selection) } : null;

/** Takes a preview from the server: dropped items leave the selection and are named. */
export function withPreview(selection: SourceSelection, preview: SourcesPreview): SourceSelection {
  const gone = new Set(preview.dropped.map(sourceKey));
  const labels = new Map(preview.items.map((item) => [sourceKey(item), item.label]));
  return {
    chosen: selection.chosen.filter((item) => !gone.has(sourceKey(item))).map((item) => ({ ...item, label: labels.get(sourceKey(item)) ?? item.label })),
    preview,
    dropped: selection.chosen.filter((item) => gone.has(sourceKey(item))).map((item) => item.label),
    edits: selection.edits,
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
