import type { BlogAiDeps } from "@sahan-sac/blog-kit/deps";
import type { OutlineEntry } from "@sahan-sac/blog-kit/outline";
import { generateOutline } from "@sahan-sac/blog-kit/outline-ai";
import type { SourceMention } from "@sahan-sac/blog-kit/redact";
import { isPrivateSourceKind, sourceKey, type PostSourceRef, type SourcesPreview } from "@sahan-sac/blog-kit/sources";

import type { SourceActor } from "@/lib/blog/sources/core";
import { visibleSourceRefs } from "@/lib/blog/sources/private-steps";
import type { SourcesStepResult } from "@/lib/blog/sources/private";
import type { WritingSessionRow } from "@/lib/data/writing";

// Planning the Outline of a writing session. It knows no request and no
// signed-in user, so the admin route and the Topic queue both call it.

/** One model call of a step, given the sources' text and only the Providers it may go to. */
export type StepCall<T> = (step: { sourcesText: string; ai: BlogAiDeps }) => Promise<T>;

export interface PlanDeps {
  find(sessionId: string): Promise<WritingSessionRow | null>;
  /** Replaces the Outline if the session is still at `session.version`; null when it changed or is gone. */
  saveOutline(session: WritingSessionRow, sections: readonly OutlineEntry[]): Promise<WritingSessionRow | null>;
  /** Runs the call with the session's Post sources and its chosen model first, or says why it may not. */
  runStep<T>(session: WritingSessionRow, call: StepCall<T>): Promise<SourcesStepResult<T>>;
}

export type PlanResult =
  /** `mentions`: private Post sources named in the new Outline. Show them. */
  | { status: "planned"; session: WritingSessionRow; mentions: SourceMention[] }
  /** The Outline or the settings changed while the model was answering: nothing was saved, so ask. */
  | { status: "changed"; session: WritingSessionRow; proposal: OutlineEntry[]; mentions: SourceMention[] }
  /** The caller has not seen the newest Outline: no model was asked. */
  | { status: "stale"; session: WritingSessionRow }
  /** The writer has not confirmed the Post sources as they are now: no model was asked. */
  | { status: "sources"; reason: "changed" | "unconfirmed"; preview: SourcesPreview }
  | { status: "gone" }
  | { status: "failed"; error: string };

/** Replaces the whole Outline, finished sections included: confirm that with the writer first. */
export async function planOutline(
  sessionId: string,
  deps: PlanDeps,
  options: { purpose?: string; expectedVersion?: number; signal?: AbortSignal } = {}
): Promise<PlanResult> {
  const session = await deps.find(sessionId);
  if (!session) return { status: "gone" };
  if (options.expectedVersion !== undefined && options.expectedVersion !== session.version) return { status: "stale", session };

  const step = await deps.runStep(session, ({ sourcesText, ai }) => generateOutline({ ...session, sourcesText }, ai, options));
  if (step.status === "refused") return { status: "failed", error: step.error };
  if (step.status !== "ok") return { status: "sources", reason: step.status, preview: step.preview };
  const plan = step.value;
  if (!plan.ok) return { status: "failed", error: plan.error };

  const mentions = step.mentions(plan.sections.map(({ heading, notes }) => `${heading}\n${notes}`).join("\n\n"));
  const saved = await deps.saveOutline(session, plan.sections);
  if (saved) return { status: "planned", session: saved, mentions };
  const latest = await deps.find(sessionId);
  return latest ? { status: "changed", session: latest, proposal: plan.sections, mentions } : { status: "gone" };
}

/**
 * The sources to save when `actor` chose `chosen`. A private source that was
 * saved before always stays: the text already written came from it, so removing
 * it must not lift the developer gate. A new one is taken from a developer only.
 */
export function chosenSources(chosen: readonly PostSourceRef[], before: readonly PostSourceRef[], actor: Pick<SourceActor, "role">): PostSourceRef[] {
  const visible = visibleSourceRefs(chosen, actor);
  const allowed = chosen.filter((_, i) => "id" in visible[i]!);
  const keys = new Set(allowed.map(sourceKey));
  return [...before.filter((ref) => isPrivateSourceKind(ref.kind) && !keys.has(sourceKey(ref))), ...allowed];
}
