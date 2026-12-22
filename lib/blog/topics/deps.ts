import "server-only";

import { audit } from "@/lib/admin/audit";
import { previewSources } from "@/lib/blog/sources/core";
import { realSourceDeps } from "@/lib/blog/sources/readers";
import { planOutline } from "@/lib/blog/writing/core";
import { planDeps } from "@/lib/blog/writing/deps";
import { repos, withTx } from "@/lib/data";

import { publicRefs, type TopicStepDeps } from "./core";
import { createTopicDraft } from "./draft";

/** The log Purpose of every model call the queue makes. */
export const QUEUE_PURPOSE = "blog-queue";

/** The live dependencies of runTopicStep, for "Write now" and the daily schedule. */
export function topicStepDeps(): TopicStepDeps {
  return {
    topics: repos.blogTopics,
    writing: repos.writing,
    async plan(session, actor) {
      const sources = await previewSources(publicRefs(session.sources), actor ?? { id: "", email: "", role: "" }, realSourceDeps());
      const result = await planOutline(session.id, { ...planDeps(actor), sourcesText: async () => sources.text }, { purpose: QUEUE_PURPOSE });
      // "changed" and "gone" saved nothing: the next step reads what is there now.
      return result.status === "failed" ? { ok: false, error: result.error } : { ok: true, droppedSources: sources.dropped.length };
    },
    async writeSection() {
      throw new Error("Not wired yet: needs the section writer of #155.");
    },
    createDraft: (topic, session, actor) => createTopicDraft(topic, session, actor, { withTx, audit }),
  };
}
