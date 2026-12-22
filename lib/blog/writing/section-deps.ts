import "server-only";

import type { SourcesConfirmation } from "@/lib/blog/sources/core";
import { repos, withTx } from "@/lib/data";

import type { RunStep } from "./core";
import { queueStep, writerStep, type QueueSources } from "./deps";
import { saveSectionAs } from "./section-store";
import type { SectionDeps } from "./sections";

export type { QueueSources } from "./deps";

const sectionDeps = (step: RunStep): SectionDeps => ({
  find: (id) => repos.writing.find(id),
  async post(session) {
    const post = session.postId ? await repos.posts.find(session.postId) : null;
    return post && { content: post.content, draft: post.status === "DRAFT" };
  },
  step,
  claim: (claim, now, until) => repos.writing.claim(claim, now, until),
  release: (claim) => repos.writing.release(claim),
  fail: (claim, error) => withTx((tx) => tx.writing.failSection(claim, error)),
  save: saveSectionAs,
});

/** writeSection for a writer's request. */
export const adminSectionDeps = (confirmation: SourcesConfirmation | null): SectionDeps => sectionDeps(writerStep(confirmation));

/** writeSection for the Topic queue. */
export const queueSectionDeps = (sources: QueueSources): SectionDeps => sectionDeps(queueStep(sources));
