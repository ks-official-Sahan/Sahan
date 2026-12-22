import type { BlogAiDeps } from "@sahan-sac/blog-kit/deps";
import type { OutlineEntry } from "@sahan-sac/blog-kit/outline";
import { generateOutline } from "@sahan-sac/blog-kit/outline-ai";
import type { SourcesPreview } from "@sahan-sac/blog-kit/sources";

import type { SourceMention } from "@/lib/blog/sources/private-steps";
import type { WritingSessionRow } from "@/lib/data/writing";

import type { WritingActor } from "./store";

// Planning the Outline of a writing session. It knows no request and no
// signed-in user, so the admin route and the Topic queue both call it.

export type StepResult<T> =
  /** Call `mentions` with the new text and show what it finds. */
  | { status: "ok"; value: T; mentions(text: string): SourceMention[] }
  /** The writer has not confirmed this text, or it changed since: show it and ask. */
  | { status: "sources"; preview: SourcesPreview }
  /** `error` is safe to show and store. */
  | { status: "refused"; error: string };

type Run<T> = (given: { sourcesText: string; ai: BlogAiDeps }) => Promise<T>;

/** Runs one model call with the sources text and the Providers that may get it (./deps). `run` uses only what it is given. */
export type RunStep = <T>(session: WritingSessionRow, actor: WritingActor, run: Run<T>) => Promise<StepResult<T>>;

export interface PlanDeps {
  find(sessionId: string): Promise<WritingSessionRow | null>;
  /** Replaces the Outline if the session is still at `session.version`; null when it changed or is gone. */
  saveOutline(session: WritingSessionRow, sections: readonly OutlineEntry[]): Promise<WritingSessionRow | null>;
  step<T>(session: WritingSessionRow, run: Run<T>): Promise<StepResult<T>>;
}

export type PlanResult =
  /** `mentions`: names or links of private sources found in the Outline; show them. */
  | { status: "planned"; session: WritingSessionRow; mentions: SourceMention[] }
  | { status: "sources"; preview: SourcesPreview }
  /** The Outline or the settings changed while the model was answering: nothing was saved, so ask. */
  | { status: "changed"; session: WritingSessionRow; proposal: OutlineEntry[] }
  /** The caller has not seen the newest Outline: no model was asked. */
  | { status: "stale"; session: WritingSessionRow }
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

  const step = await deps.step(session, ({ sourcesText, ai }) => generateOutline({ ...session, sourcesText }, ai, options));
  if (step.status === "sources") return step;
  if (step.status === "refused") return { status: "failed", error: step.error };
  const plan = step.value;
  if (!plan.ok) return { status: "failed", error: plan.error };

  const mentions = step.mentions(plan.sections.map(({ heading, notes }) => `${heading}\n${notes}`).join("\n"));
  const saved = await deps.saveOutline(session, plan.sections);
  if (saved) return { status: "planned", session: saved, mentions };
  const latest = await deps.find(sessionId);
  return latest ? { status: "changed", session: latest, proposal: plan.sections } : { status: "gone" };
}
