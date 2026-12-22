import "server-only";

import { realBlogDeps, type BlogAiDeps } from "@sahan-sac/blog-kit/deps";
import { isPublicSourceKind, type PublicSourceKind } from "@sahan-sac/blog-kit/sources";

import { recordAiRun } from "@/lib/ai/activity/record";
import { blogAvailable } from "@/lib/ai/availability";
import { blogSiteWithGuidance } from "@/lib/ai/context";
import { loadAiRuntime } from "@/lib/ai/runtime";
import type { SourcesConfirmation } from "@/lib/blog/sources/core";
import { realPrivateSourceDeps, runStepWithSources } from "@/lib/blog/sources/private";
import { sourceRefsSchema } from "@/lib/blog/sources/schema";
import { repos } from "@/lib/data";
import type { WritingSessionRow } from "@/lib/data/writing";

import type { PlanDeps, RunStep } from "./core";
import { saveOutlineAs, type WritingActor } from "./store";

// Where a writing step gets its sources text and its Providers, always
// together: private sources limit the Providers. A writer and the Topic queue
// have separate ways in, so a private source cannot enter through the queue.

/** Sources the queue read itself, with no writer to confirm them. Public kinds only. */
export interface QueueSources {
  refs: ReadonlyArray<{ kind: PublicSourceKind; id: string }>;
  /** previewSources(refs).text, as it is. */
  text: string;
}

const NO_PROVIDER = { status: "refused", error: "No AI provider is configured or reachable right now." } as const;

async function loadAi(session: WritingSessionRow): Promise<BlogAiDeps | null> {
  const runtime = await loadAiRuntime("blog", { first: session.model });
  if (!blogAvailable(runtime)) return null;
  return realBlogDeps(runtime.providers, await blogSiteWithGuidance(), recordAiRun, runtime.reserve);
}

/** A writer's request: the session's saved sources, private ones included, against what the writer confirmed. */
export function writerStep(confirmation: SourcesConfirmation | null): RunStep {
  return async (session, actor, run) => {
    if (!actor) return { status: "refused", error: "Sign in again to write this post." };
    const ai = await loadAi(session);
    if (!ai) return NO_PROVIDER;
    if (session.sources.length === 0) return { status: "ok", value: await run({ sourcesText: "", ai }), mentions: () => [] };

    const refs = sourceRefsSchema.safeParse(session.sources);
    if (!refs.success) return { status: "refused", error: "This post's sources could not be read. Choose them again." };
    const result = await runStepWithSources({ refs: refs.data, actor, confirmation, sessionId: session.id, ai, run }, realPrivateSourceDeps());
    return result.status === "changed" || result.status === "unconfirmed" ? { status: "sources", preview: result.preview } : result;
  };
}

/** The Topic queue: only the text given here is sent. A session that holds a private source is refused. */
export function queueStep(sources: QueueSources): RunStep {
  return async (session, _actor, run) => {
    if (![...session.sources, ...sources.refs].every(({ kind }) => isPublicSourceKind(kind))) {
      return { status: "refused", error: "A private source cannot be used in the Topic queue." };
    }
    const ai = await loadAi(session);
    return ai ? { status: "ok", value: await run({ sourcesText: sources.text, ai }), mentions: () => [] } : NO_PROVIDER;
  };
}

const planDepsWith = (actor: WritingActor, step: RunStep): PlanDeps => ({
  find: (id) => repos.writing.find(id),
  saveOutline: (session, sections) => saveOutlineAs(actor, session, { sections }, "post.outline.planned"),
  step: (session, run) => step(session, actor, run),
});

/** planOutline for a writer's request. */
export const planDeps = (actor: WritingActor, confirmation: SourcesConfirmation | null): PlanDeps => planDepsWith(actor, writerStep(confirmation));

/** planOutline for the Topic queue. */
export const queuePlanDeps = (actor: WritingActor, sources: QueueSources): PlanDeps => planDepsWith(actor, queueStep(sources));
