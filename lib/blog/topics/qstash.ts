import { callDirectly, queueConfig, sendMessage, type QueueConfig } from "@/lib/cron/queue";

import { STEP_RETRIES, type StepMessage } from "./schedule";

export const STEP_PATH = "/api/cron/blog-topics/step";

export type QstashConfig = QueueConfig;

/** Null when QStash cannot be used: the schedule then starts nothing and the settings page says so. */
export const qstashConfig = queueConfig;

/**
 * Hands one step to QStash. The deduplication id drops a second copy of the
 * same step, so a repeated message does not start a second chain. Throws when
 * QStash did not take it.
 */
export function sendStep(message: StepMessage, origin: string, config: QstashConfig, fetchImpl: typeof fetch = fetch): Promise<void> {
  return sendMessage({ path: STEP_PATH, body: message, retries: STEP_RETRIES, deduplicationId: `blog-topic-${message.topicId}-${message.run}-${message.step}` }, origin, config, fetchImpl);
}

/**
 * Starts the step on the site itself, for when QStash is down or over its
 * limit. Nothing repeats this call: a step lost here is sent again by the next
 * daily run, like a lost message.
 */
export function startStepDirectly(message: StepMessage, origin: string, cronSecret: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  return callDirectly({ path: STEP_PATH, body: message }, origin, cronSecret, fetchImpl);
}
