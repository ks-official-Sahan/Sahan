import type { WritingSectionRow, WritingSessionRow, WritingSettings } from "@/lib/data/writing";

// A writing session as the editor page gets it: no claim token, no ids the
// page has no use for. Safe to import from client components.

export type WritingSectionView = Pick<WritingSectionRow, "id" | "heading" | "notes" | "state" | "writtenBy" | "error" | "version">;

export type WritingView = Pick<WritingSessionRow, "id" | "version"> & {
  settings: Omit<WritingSettings, "sources">;
  sections: WritingSectionView[];
};

export function writingView(session: WritingSessionRow): WritingView {
  const { id, version, brief, instructions, reference, tone, length, model } = session;
  return {
    id,
    version,
    settings: { brief, instructions, reference, tone, length, model },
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
