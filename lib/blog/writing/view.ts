import { isPrivateSourceKind, isPublicSourceKind, type PostSourceRef } from "@sahan-sac/blog-kit/sources";

import { visibleSourceRefs } from "@/lib/blog/sources/private-steps";
import type { WritingSectionRow, WritingSessionRow, WritingSettings } from "@/lib/data/writing";

// A writing session as the editor page gets it: no claim token, no ids the
// page has no use for. Client components import the types only.

export type WritingSectionView = Pick<WritingSectionRow, "id" | "heading" | "notes" | "state" | "writtenBy" | "error" | "version">;

export type WritingView = Pick<WritingSessionRow, "id" | "version"> & {
  settings: Omit<WritingSettings, "sources"> & { sources: PostSourceRef[] };
  /** Private sources this user may not see: only how many. */
  hiddenSources: number;
  sections: WritingSectionView[];
};

type Viewer = { role: string };

function splitSources(sources: WritingSettings["sources"], viewer: Viewer) {
  const known = sources.filter((ref): ref is PostSourceRef => isPublicSourceKind(ref.kind) || isPrivateSourceKind(ref.kind));
  const visible = visibleSourceRefs(known, viewer);
  return { seen: visible.filter((ref): ref is PostSourceRef => "id" in ref), hidden: known.filter((_, i) => !("id" in visible[i]!)) };
}

/**
 * What to save when `viewer` chose `chosen`. Private sources they cannot see
 * stay, because their page could not send them; private ones they may not use
 * are not added.
 */
export function chosenSources(chosen: readonly PostSourceRef[], before: WritingSettings["sources"], viewer: Viewer): PostSourceRef[] {
  return [...splitSources(before, viewer).hidden, ...splitSources([...chosen], viewer).seen];
}

export function writingView(session: WritingSessionRow, viewer: Viewer): WritingView {
  const { id, version, brief, instructions, reference, tone, length, model } = session;
  const { seen, hidden } = splitSources(session.sources, viewer);
  return {
    id,
    version,
    settings: { brief, instructions, reference, tone, length, model, sources: seen },
    hiddenSources: hidden.length,
    sections: session.sections.map((section) => ({
      id: section.id,
      heading: section.heading,
      notes: section.notes,
      state: section.state,
      writtenBy: section.writtenBy,
      error: section.error,
      version: section.version,
    })),
  };
}
