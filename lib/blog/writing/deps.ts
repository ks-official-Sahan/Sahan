import "server-only";

import { realBlogDeps } from "@sahan-sac/blog-kit/deps";

import { recordAiRun } from "@/lib/ai/activity/record";
import { blogAvailable } from "@/lib/ai/availability";
import { blogSiteWithGuidance } from "@/lib/ai/context";
import { loadAiRuntime } from "@/lib/ai/runtime";
import type { SourceActor, SourcesConfirmation } from "@/lib/blog/sources/core";
import { realPrivateSourceDeps, runStepWithSources, type SourcesStepResult } from "@/lib/blog/sources/private";
import { repos } from "@/lib/data";
import type { WritingSessionRow } from "@/lib/data/writing";

import type { PlanDeps, StepCall } from "./core";
import { saveOutlineAs } from "./store";

/** Runs one model call of a session for a signed-in writer: chosen model first, Post sources checked. */
export async function runSessionStep<T>(
  session: WritingSessionRow,
  actor: SourceActor,
  confirmation: SourcesConfirmation | null | undefined,
  call: StepCall<T>
): Promise<SourcesStepResult<T>> {
  const runtime = await loadAiRuntime("blog", { first: session.model });
  if (!blogAvailable(runtime)) return { status: "refused", error: "No AI provider is configured or reachable right now." };
  const ai = realBlogDeps(runtime.providers, await blogSiteWithGuidance(), recordAiRun, runtime.reserve);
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
