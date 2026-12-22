import "server-only";

import { realBlogDeps, type BlogAiDeps } from "@sahan-sac/blog-kit/deps";
import { isPublicSourceKind, type PublicSourceKind } from "@sahan-sac/blog-kit/sources";

import { recordAiRun } from "@/lib/ai/activity/record";
import { blogAvailable } from "@/lib/ai/availability";
import { blogSiteWithGuidance } from "@/lib/ai/context";
import { loadAiRuntime } from "@/lib/ai/runtime";
import type { SourceActor, SourcesConfirmation } from "@/lib/blog/sources/core";
import { realPrivateSourceDeps, runStepWithSources, type SourcesStepResult } from "@/lib/blog/sources/private";
import { repos } from "@/lib/data";
import type { WritingSessionRow } from "@/lib/data/writing";

import type { PlanDeps, StepCall } from "./core";
import { saveOutlineAs, type WritingActor } from "./store";

const NO_PROVIDER = { status: "refused", error: "No AI provider is configured or reachable right now." } as const;

async function sessionAi(session: WritingSessionRow): Promise<BlogAiDeps | null> {
  const runtime = await loadAiRuntime("blog", { first: session.model });
  if (!blogAvailable(runtime)) return null;
  return realBlogDeps(runtime.providers, await blogSiteWithGuidance(), recordAiRun, runtime.reserve);
}

/** Runs one model call of a session for a signed-in writer: chosen model first, Post sources checked. */
export async function runSessionStep<T>(
  session: WritingSessionRow,
  actor: SourceActor,
  confirmation: SourcesConfirmation | null | undefined,
  call: StepCall<T>
): Promise<SourcesStepResult<T>> {
  const ai = await sessionAi(session);
  if (!ai) return NO_PROVIDER;
  // Without sources there is nothing to confirm or to protect.
  if (session.sources.length === 0) return { status: "ok", value: await call({ sourcesText: "", ai }), mentions: () => [] };
  return runStepWithSources({ refs: session.sources, actor, confirmation, sessionId: session.id, ai, run: call }, realPrivateSourceDeps());
}

/** The live dependencies of planOutline for a signed-in writer. */
export function planDeps(actor: SourceActor, confirmation?: SourcesConfirmation | null): PlanDeps {
  return {
    find: (id) => repos.writing.find(id),
    saveOutline: (session, sections) => saveOutlineAs(actor, session, { sections }, "post.outline.planned"),
    runStep: (session, call) => runSessionStep(session, actor, confirmation, call),
  };
}

/** Sources the Topic queue read itself, with no writer to confirm them. Public kinds only. */
export interface QueueSources {
  refs: ReadonlyArray<{ kind: PublicSourceKind; id: string }>;
  /** previewSources(refs).text, as it is. */
  text: string;
}

/** Runs one model call for the Topic queue: only the text given here is sent. A session that holds a private source is refused. */
export async function runQueueStep<T>(session: WritingSessionRow, sources: QueueSources, call: StepCall<T>): Promise<SourcesStepResult<T>> {
  if (![...session.sources, ...sources.refs].every(({ kind }) => isPublicSourceKind(kind))) {
    return { status: "refused", error: "A private source cannot be used in the Topic queue." };
  }
  const ai = await sessionAi(session);
  return ai ? { status: "ok", value: await call({ sourcesText: sources.text, ai }), mentions: () => [] } : NO_PROVIDER;
}

/** The live dependencies of planOutline for the Topic queue. */
export function queuePlanDeps(actor: WritingActor, sources: QueueSources): PlanDeps {
  return {
    find: (id) => repos.writing.find(id),
    saveOutline: (session, sections) => saveOutlineAs(actor, session, { sections }, "post.outline.planned"),
    runStep: (session, call) => runQueueStep(session, sources, call),
  };
}
