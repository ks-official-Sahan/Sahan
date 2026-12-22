import { isPublicSourceKind, type PublicSourceKind } from "@sahan-sac/blog-kit/sources";

import type { BlogTopicRepo, BlogTopicRow, TopicState } from "@/lib/data/blog-topics";
import { UniqueViolation } from "@/lib/data/errors";
import type { WritingRepo, WritingSectionRow, WritingSessionRow, WritingSettings, WritingSourceRef } from "@/lib/data/writing";

// Writing a topic from the queue, one step per call: the Outline, then one
// section at a time, then the draft. "Write now" and the daily schedule both
// call this. Nothing here, or behind its deps, can publish or schedule a post
// (./no-publish.test.ts).

/** Who runs the step; null for the schedule. */
export type TopicActor = { id: string; email: string; role: string } | null;

export type TopicStepResult =
  /** The step is saved: call again for the next one. `droppedSources` are Post sources no longer public. */
  | { status: "continue"; done: number; total: number; droppedSources?: number }
  | { status: "ready"; postId: string | null }
  | { status: "failed"; error: string }
  /** Another request is writing this section: nothing was done, try again later. */
  | { status: "busy" }
  /** Not started: call startTopic first. */
  | { status: "waiting" }
  | { status: "gone" };

export type SectionStepResult =
  /** "changed" saved nothing, so the next step writes the section again. "already" means it was finished before this request held the claim. */
  { status: "written" | "already" | "changed" | "busy" | "gone" } | { status: "failed"; error: string };

export interface TopicStepDeps {
  topics: Pick<BlogTopicRepo, "find" | "fail">;
  writing: Pick<WritingRepo, "find" | "create">;
  /** Asks for the Outline once and saves it on the session. */
  plan(session: WritingSessionRow, actor: TopicActor): Promise<{ ok: true; droppedSources: number } | { ok: false; error: string }>;
  /** Writes one section under the session's claim. Must not write one that is done once the claim is held. */
  writeSection(session: WritingSessionRow, section: WritingSectionRow, actor: TopicActor): Promise<SectionStepResult>;
  /** Turns the finished sections into a draft and marks the topic ready, in one transaction. Null when another request did. */
  createDraft(topic: BlogTopicRow, session: WritingSessionRow, actor: TopicActor): Promise<string | null>;
}

/** The public Post sources among stored references, whatever the role: nobody previews what the queue sends. */
export const publicRefs = (sources: readonly WritingSourceRef[]): Array<{ kind: PublicSourceKind; id: string }> =>
  sources.flatMap(({ kind, id }) => (isPublicSourceKind(kind) ? [{ kind, id }] : []));

const settingsOf = (topic: BlogTopicRow): WritingSettings => ({
  brief: topic.title,
  instructions: topic.notes,
  reference: "",
  tone: topic.tone,
  length: topic.length,
  model: null,
  sources: publicRefs(topic.sources),
});

/** The repositories starting a topic needs: pass the ones withTx hands over. */
export interface StartTopicTx {
  blogTopics: Pick<BlogTopicRepo, "find" | "start">;
  writing: Pick<WritingRepo, "find" | "saveSettings">;
}

/**
 * Takes a topic out of the queue for writing. Call it inside withTx, with the
 * audit row and, for the schedule, the day's row. A person may start a waiting
 * or a failed topic; the schedule passes `["waiting"]`. False when it is in
 * another state or gone. A retry keeps the Outline and the finished sections.
 */
export async function startTopic(id: string, tx: StartTopicTx, options: { from: readonly TopicState[]; now: Date }): Promise<boolean> {
  if (!(await tx.blogTopics.start(id, options.from, options.now))) return false;
  const topic = await tx.blogTopics.find(id);
  const session = topic?.sessionId ? await tx.writing.find(topic.sessionId) : null;
  // The topic may have been edited since it failed.
  if (topic && session && !(await tx.writing.saveSettings(session.id, session.version, settingsOf(topic)))) {
    throw new Error("The writing session changed while its topic was started.");
  }
  return true;
}

async function sessionFor(topic: BlogTopicRow, actor: TopicActor, deps: TopicStepDeps): Promise<WritingSessionRow | null> {
  if (topic.sessionId) return deps.writing.find(topic.sessionId);
  try {
    return await deps.writing.create({ ...settingsOf(topic), topicId: topic.id, createdById: actor?.id ?? topic.createdById });
  } catch (error) {
    if (!(error instanceof UniqueViolation)) throw error;
    // The same step ran twice at once: use the session the other one made.
    const latest = await deps.topics.find(topic.id);
    return latest?.sessionId ? deps.writing.find(latest.sessionId) : null;
  }
}

/** Where a topic that needs no more work stands; null while it is being written. */
function settled(topic: BlogTopicRow | null): TopicStepResult | null {
  if (!topic) return { status: "gone" };
  if (topic.state === "ready") return { status: "ready", postId: topic.postId };
  if (topic.state === "failed") return { status: "failed", error: topic.error ?? "It could not be written." };
  return topic.state === "waiting" ? { status: "waiting" } : null;
}

/**
 * Runs the next step of a started topic; at most one model request chain, so it
 * fits a 60 s request. What to do comes from what is saved, so repeating a call
 * continues instead of writing something twice. An unexpected error is thrown
 * and leaves the topic "writing": run the step again.
 */
export async function runTopicStep(topicId: string, actor: TopicActor, deps: TopicStepDeps): Promise<TopicStepResult> {
  const topic = await deps.topics.find(topicId);
  const end = settled(topic);
  if (end || !topic) return end ?? { status: "gone" };

  const failed = async (error: string): Promise<TopicStepResult> => {
    await deps.topics.fail(topicId, error);
    return { status: "failed", error };
  };

  // Refused when a topic is saved; checked again here, because nobody previews what the queue sends.
  if (!topic.sources.every(({ kind }) => isPublicSourceKind(kind))) return failed("A private Post source cannot be used in the Topic queue. Edit the topic and save it.");

  const session = await sessionFor(topic, actor, deps);
  if (!session) return { status: "gone" };

  if (session.sections.length === 0) {
    // shortcut: two calls at the same moment may both ask for an Outline (only one is saved), add a claim if that costs too much.
    const plan = await deps.plan(session, actor);
    if (!plan.ok) return failed(plan.error);
    const planned = await deps.writing.find(session.id);
    return { status: "continue", done: 0, total: planned?.sections.length ?? 0, ...(plan.droppedSources ? { droppedSources: plan.droppedSources } : {}) };
  }

  const total = session.sections.length;
  const done = session.sections.filter((section) => section.state === "done").length;
  const next = session.sections.find((section) => section.state !== "done");
  if (next) {
    const result = await deps.writeSection(session, next, actor);
    if (result.status === "failed") return failed(`${next.heading}: ${result.error}`);
    if (result.status === "busy" || result.status === "gone") return { status: result.status };
    return { status: "continue", done: result.status === "changed" ? done : done + 1, total };
  }

  const postId = await deps.createDraft(topic, session, actor);
  if (postId) return { status: "ready", postId };
  return settled(await deps.topics.find(topicId)) ?? { status: "busy" };
}
