import type { SourceActor } from "@/lib/blog/sources/core";
import { visibleSourceRefs } from "@/lib/blog/sources/private-steps";
import type { WritingSectionRow, WritingSessionRow, WritingSettings } from "@/lib/data/writing";

// A writing session as the editor page gets it: no claim token, no ids the
// page has no use for, and private Post sources hidden from anyone but a
// developer. Client components import its types only.

export type WritingSectionView = Pick<WritingSectionRow, "id" | "heading" | "notes" | "state" | "writtenBy" | "error" | "version">;

export type WritingView = Pick<WritingSessionRow, "id" | "version"> & {
  settings: Omit<WritingSettings, "sources">;
  /** A private source is only { kind: "private" } to anyone but a developer. */
  sources: ReturnType<typeof visibleSourceRefs>;
  sections: WritingSectionView[];
};

export function writingView(session: WritingSessionRow, viewer: Pick<SourceActor, "role">): WritingView {
  const { id, version, brief, instructions, reference, tone, length, model } = session;
  return {
    id,
    version,
    settings: { brief, instructions, reference, tone, length, model },
    sources: session.sources.length ? visibleSourceRefs(session.sources, viewer) : [],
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
