import { OUTLINE_MAX_SECTIONS } from "@sahan-sac/blog-kit/outline";
import { z } from "zod";

import type { BlogTopicRow } from "@/lib/data/blog-topics";

import type { TopicStepResult } from "./core";

// The Topic queue's daily schedule. One daily run starts at most one topic; each
// later step is its own QStash message (POST /api/cron/blog-topics/step), so each
// stays inside the 60 s limit. What a step does comes from what is saved, so a
// message delivered twice continues the post instead of writing something twice.

/** The Outline, every section and the draft, with room for steps that saved nothing. */
export const MAX_STEPS = OUTLINE_MAX_SECTIONS + 10;
/** How often QStash tries one step message again. */
export const STEP_RETRIES = 3;
/** Longer than a section's claim (CLAIM_MS), so a retry finds the claim over. */
export const BUSY_RETRY_SECONDS = 90;
/** A topic still being written after this is failed, so it cannot hold up the queue. */
export const STUCK_AFTER_MS = 3 * 24 * 60 * 60 * 1000;

export const stepMessageSchema = z.object({
  topicId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  /** The UTC day of the daily run that sent the first message. */
  run: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  step: z.number().int().min(1).max(MAX_STEPS + 1),
});
export type StepMessage = z.infer<typeof stepMessageSchema>;

/** Midnight UTC of the day `now` is in. */
export const utcDay = (now: Date): Date => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

export type StartOutcome = "started" | "day_taken" | "topic_taken";

export interface DailyDeps {
  now: Date;
  /** QStash can be reached and can call back. */
  configured: boolean;
  /** Read from the database, not a cache, so switching it off counts at once. */
  enabled(): Promise<boolean>;
  aiAvailable(): Promise<boolean>;
  /** The topic the schedule started last, whatever its state now. */
  lastScheduled(): Promise<BlogTopicRow | null>;
  firstWaiting(): Promise<BlogTopicRow | null>;
  /** Takes the day and starts the topic in one transaction, or does neither. */
  start(topicId: string, day: Date): Promise<StartOutcome>;
  fail(topicId: string, error: string): Promise<unknown>;
  send(message: StepMessage): Promise<void>;
}

export type DailyResult = {
  ok: boolean;
  status: "not_configured" | "continued" | "off" | "empty" | "no_provider" | StartOutcome;
};

/**
 * The daily job. A topic the schedule started and did not finish comes first,
 * also when the switch is off: its next message was lost, and it is sent again
 * instead of starting a second topic. A failed `send` is thrown, so QStash runs
 * the job again and the same rule picks the topic up.
 */
export async function runDailySchedule(deps: DailyDeps): Promise<DailyResult> {
  if (!deps.configured) return { ok: true, status: "not_configured" };
  const day = utcDay(deps.now);
  const first = (topicId: string) => deps.send({ topicId, run: day.toISOString().slice(0, 10), step: 1 });

  const last = await deps.lastScheduled();
  if (last?.state === "writing") {
    if (deps.now.getTime() - (last.startedAt?.getTime() ?? 0) <= STUCK_AFTER_MS) {
      await first(last.id);
      return { ok: true, status: "continued" };
    }
    await deps.fail(last.id, "Writing stopped part way. Try it again to continue.");
  }

  if (!(await deps.enabled())) return { ok: true, status: "off" };
  const topic = await deps.firstWaiting();
  if (!topic) return { ok: true, status: "empty" };
  // Asked first, so a topic does not fail only because nothing can write it today.
  if (!(await deps.aiAvailable())) return { ok: true, status: "no_provider" };

  const outcome = await deps.start(topic.id, day);
  if (outcome === "started") await first(topic.id);
  // Someone took this topic a moment ago: not ok, so QStash runs the job again for the next one.
  return { ok: outcome !== "topic_taken", status: outcome };
}

export interface StepDeps {
  run(topicId: string): Promise<TopicStepResult>;
  fail(topicId: string, error: string): Promise<unknown>;
  send(message: StepMessage): Promise<void>;
  /** Tells people about the draft, once for each topic. */
  notifyReady(topicId: string, postId: string): Promise<void>;
}

/** One message: one step, then the next message. Thrown errors leave the topic as saved, for QStash to try again. */
export async function runScheduledStep(message: StepMessage, deps: StepDeps): Promise<TopicStepResult["status"]> {
  if (message.step > MAX_STEPS) {
    await deps.fail(message.topicId, "Writing took too many steps. Try it again to continue.");
    return "failed";
  }
  const result = await deps.run(message.topicId);
  if (result.status === "continue") await deps.send({ ...message, step: message.step + 1 });
  // No postId: the draft was deleted since, so there is nothing to review.
  if (result.status === "ready" && result.postId) await deps.notifyReady(message.topicId, result.postId);
  return result.status;
}
