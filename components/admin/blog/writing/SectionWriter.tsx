"use client";

import type { WritingView } from "@/lib/blog/writing/view";

export interface SectionWriterProps {
  /** The saved session; `writing.settings.model` is the model chosen for this post, or null. */
  writing: WritingView;
  /** True while the Outline has unsaved changes or is being saved or planned: do not start a section then. */
  disabled: boolean;
  /** Hand back the session after a section was saved, so the Outline above shows its new state. */
  onWriting: (writing: WritingView) => void;
}

/** The place under the Outline where its sections are written (#155). Shown once the Outline has a section. */
export default function SectionWriter(_props: SectionWriterProps) {
  return null;
}
