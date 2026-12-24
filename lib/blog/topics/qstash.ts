import { STEP_RETRIES, type StepMessage } from "./schedule";

export const STEP_PATH = "/api/cron/blog-topics/step";

export interface QstashConfig {
  token: string;
  url: string;
  /** CRON_SECRET, forwarded so the step route can verify the message. */
  cronSecret: string;
}

/** Null when QStash cannot be used: the schedule then starts nothing and the settings page says so. */
export function qstashConfig(env: Record<string, string | undefined>): QstashConfig | null {
  const token = env.QSTASH_TOKEN?.trim();
  const cronSecret = env.CRON_SECRET?.trim();
  if (!token || !cronSecret) return null;
  return { token, cronSecret, url: (env.QSTASH_URL?.trim() || "https://qstash.upstash.io").replace(/\/+$/, "") };
}

/**
 * Hands one step to QStash. The deduplication id drops a second copy of the
 * same step (QStash keeps ids for 10 minutes), so a repeated message does not
 * start a second chain. Throws when QStash did not take it.
 */
export async function sendStep(message: StepMessage, origin: string, config: QstashConfig, fetchImpl: typeof fetch = fetch): Promise<void> {
  const response = await fetchImpl(`${config.url}/v2/publish/${origin}${STEP_PATH}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.token}`,
      "Content-Type": "application/json",
      "Upstash-Method": "POST",
      "Upstash-Retries": String(STEP_RETRIES),
      "Upstash-Deduplication-Id": `blog-topic-${message.topicId}-${message.run}-${message.step}`,
      "Upstash-Forward-Authorization": `Bearer ${config.cronSecret}`,
    },
    body: JSON.stringify(message),
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) throw new Error(`QStash did not take the next step (${response.status})`);
}
