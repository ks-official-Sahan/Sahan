import "server-only";

import { audit } from "@/lib/admin/audit";
import { previewSources } from "@/lib/blog/sources/core";
import { realSourceDeps } from "@/lib/blog/sources/readers";
import { planOutline } from "@/lib/blog/writing/core";
import { planDeps } from "@/lib/blog/writing/deps";
import { queueSectionDeps } from "@/lib/blog/writing/section-deps";
import { writeSection } from "@/lib/blog/writing/sections";
import { repos, withTx } from "@/lib/data";
import type { WritingSessionRow } from "@/lib/data/writing";

import { publicRefs, type TopicActor, type TopicStepDeps } from "./core";
import { createTopicDraft } from "./draft";

/** The log Purpose of every model call the queue makes. */
export const QUEUE_PURPOSE = "blog-queue";

/** Read again for every step, public kinds only whatever the role. */
async function sourcesFor(session: WritingSessionRow, actor: TopicActor) {
  const refs = publicRefs(session.sources);
  const { text, dropped } = await previewSources(refs, actor ?? { id: "", email: "", role: "" }, realSourceDeps());
  return { refs, text, dropped: dropped.length };
}

/** The live dependencies of runTopicStep, for "Write now" and the daily schedule. */
export function topicStepDeps(): TopicStepDeps {
  return {
    topics: repos.blogTopics,
    writing: repos.writing,
    async plan(session, actor) {
      const sources = await sourcesFor(session, actor);
      const result = await planOutline(session.id, { ...planDeps(actor), sourcesText: async () => sources.text }, { purpose: QUEUE_PURPOSE });
      // "changed" and "gone" saved nothing: the next step reads what is there now.
      return result.status === "failed" ? { ok: false, error: result.error } : { ok: true, droppedSources: sources.dropped };
    },
    async writeSection(session, section, actor) {
      const { refs, text } = await sourcesFor(session, actor);
      const result = await writeSection({ sessionId: session.id, sectionId: section.id }, { actor, purpose: QUEUE_PURPOSE, deps: queueSectionDeps({ refs, text }) });
      switch (result.status) {
        case "saved":
          return { status: "written" };
        case "done":
        case "complete":
          return { status: "already" };
        case "busy":
        case "gone":
          return { status: result.status };
        case "stale":
        case "changed":
          return { status: "changed" };
        case "sources":
          return { status: "failed", error: "A Post source needs a person to confirm it." };
        case "failed":
          return { status: "failed", error: result.error };
      }
    },
    createDraft: (topic, session, actor) => createTopicDraft(topic, session, actor, { withTx, audit }),
  };
}
