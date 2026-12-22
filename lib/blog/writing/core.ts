import type { BlogAiDeps } from "@sahan-sac/blog-kit/deps";
import type { OutlineEntry } from "@sahan-sac/blog-kit/outline";
import { generateOutline } from "@sahan-sac/blog-kit/outline-ai";

import type { WritingSessionRow } from "@/lib/data/writing";

// Planning the Outline of a writing session. It knows no request and no
// signed-in user, so the admin route and the Topic queue both call it.

export interface PlanDeps {
  find(sessionId: string): Promise<WritingSessionRow | null>;
  /** Replaces the Outline if the session is still at `session.version`; null when it changed or is gone. */
  saveOutline(session: WritingSessionRow, sections: readonly OutlineEntry[]): Promise<WritingSessionRow | null>;
  /** The providers for this session, its chosen model first. Null when none can be used. */
  ai(session: WritingSessionRow): Promise<BlogAiDeps | null>;
  /** The chosen Post sources as plain text; empty when none are chosen. */
  sourcesText(session: WritingSessionRow): Promise<string>;
}

export type PlanResult =
  | { status: "planned"; session: WritingSessionRow }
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

  const ai = await deps.ai(session);
  if (!ai) return { status: "failed", error: "No AI provider is configured or reachable right now." };

  const plan = await generateOutline({ ...session, sourcesText: await deps.sourcesText(session) }, ai, options);
  if (!plan.ok) return { status: "failed", error: plan.error };

  const saved = await deps.saveOutline(session, plan.sections);
  if (saved) return { status: "planned", session: saved };
  const latest = await deps.find(sessionId);
  return latest ? { status: "changed", session: latest, proposal: plan.sections } : { status: "gone" };
}
