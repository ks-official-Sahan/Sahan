import type { TopicStepResult } from "@/lib/blog/topics/core";

// The Topics page's rules without a browser: the order after a move, and
// asking for one step after another.

/** The ids after moving one from `from` to `to`, and the id it now stands before (null when last). */
export function moved(ids: readonly string[], from: number, to: number): { ids: string[]; beforeId: string | null } | null {
  if (from === to || from < 0 || to < 0 || from >= ids.length || to >= ids.length) return null;
  const next = [...ids];
  const [id] = next.splice(from, 1);
  next.splice(to, 0, id!);
  return { ids: next, beforeId: next[to + 1] ?? null };
}

export type StepAnswer = TopicStepResult | { status: "error"; error: string };
export type WriteEnd = Exclude<StepAnswer, { status: "continue" }>;

/** How often a section another request holds is asked for before giving up: longer than its claim lasts. */
export const BUSY_TRIES = 18;
/** More steps than an Outline can have: stops a page that would ask for ever. */
export const MAX_STEPS = 60;

/** Asks for steps until the topic is ready, failed or cannot go on. Null when `stopped`. */
export async function writeTopic(
  step: () => Promise<StepAnswer>,
  { onProgress, wait, stopped }: { onProgress(done: number, total: number, droppedSources: number): void; wait(): Promise<void>; stopped(): boolean },
): Promise<WriteEnd | null> {
  let busy = 0;
  for (let count = 0; count < MAX_STEPS; count += 1) {
    const answer = await step();
    if (stopped()) return null;
    if (answer.status === "continue") {
      busy = 0;
      onProgress(answer.done, answer.total, answer.droppedSources ?? 0);
    } else if (answer.status === "busy" && ++busy < BUSY_TRIES) {
      await wait();
      if (stopped()) return null;
    } else {
      return answer;
    }
  }
  return { status: "error", error: "Writing stopped after too many steps." };
}
