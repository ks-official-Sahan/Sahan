import "server-only";

import type { SourcesConfirmation } from "@/lib/blog/sources/core";
import { repos, withTx } from "@/lib/data";

import { runQueueStep, runSessionStep, type QueueSources } from "./deps";
import { saveSectionAs } from "./section-store";
import type { SectionDeps } from "./sections";

export type { QueueSources } from "./deps";

const sectionDeps = (runStep: SectionDeps["runStep"]): SectionDeps => ({
  find: (id) => repos.writing.find(id),
  async post(session) {
    const post = session.postId ? await repos.posts.find(session.postId) : null;
    return post && { content: post.content, draft: post.status === "DRAFT" };
  },
  runStep,
  claim: (claim, now, until) => repos.writing.claim(claim, now, until),
  release: (claim) => repos.writing.release(claim),
  fail: (claim, error) => withTx((tx) => tx.writing.failSection(claim, error)),
  save: saveSectionAs,
});

/** writeSection for a writer's request. */
export const adminSectionDeps = (confirmation: SourcesConfirmation | null): SectionDeps => 
  sectionDeps(async (session, actor, call) =>
    actor ? runSessionStep(session, actor, confirmation, call) : { status: "refused", error: "Sign in again to write this post." }
  );

/** writeSection for the Topic queue. */
export const queueSectionDeps = (sources: QueueSources): SectionDeps => sectionDeps((session, _actor, call) => runQueueStep(session, sources, call));
