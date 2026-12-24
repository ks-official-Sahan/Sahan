import { sourceKey, type SourceOption } from "@sahan-sac/blog-kit/sources";

import type { BlogTopicRow } from "@/lib/data/blog-topics";

import { publicRefs } from "./core";

/** A topic as the Topics page gets it. */
export type TopicView = Pick<BlogTopicRow, "id" | "title" | "notes" | "length" | "tone" | "state" | "error" | "postId" | "sectionsDone" | "sectionsTotal"> & {
  sources: SourceOption[];
};

/** `options` gives the sources their names. One that is not listed now is kept: saving must not drop it unseen. */
export function topicViews(topics: readonly BlogTopicRow[], options: readonly SourceOption[]): TopicView[] {
  const byKey = new Map(options.map((option) => [sourceKey(option), option]));
  return topics.map(({ id, title, notes, length, tone, state, error, postId, sectionsDone, sectionsTotal, sources }) => ({
    id,
    title,
    notes,
    length,
    tone,
    state,
    error,
    postId,
    sectionsDone,
    sectionsTotal,
    sources: publicRefs(sources).map((ref) => byKey.get(sourceKey(ref)) ?? { ...ref, label: "Not listed right now" }),
  }));
}
