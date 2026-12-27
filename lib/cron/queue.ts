// Sends one message to a route of this site: through QStash, or directly when
// QStash is down. The route checks CRON_SECRET like every scheduled job.

export interface QueueConfig {
  token: string;
  url: string;
  /** CRON_SECRET, forwarded so the route can verify the message. */
  cronSecret: string;
}

export interface QueueMessage {
  /** The route that takes it, such as /api/cron/media-moves/step. */
  path: string;
  body: unknown;
  retries: number;
  /** Drops a second copy of the same message: QStash keeps ids for 10 minutes. */
  deduplicationId?: string;
  delaySeconds?: number;
}

/** Null when QStash cannot be used. */
export function queueConfig(env: Record<string, string | undefined>): QueueConfig | null {
  const token = env.QSTASH_TOKEN?.trim();
  const cronSecret = env.CRON_SECRET?.trim();
  if (!token || !cronSecret) return null;
  return { token, cronSecret, url: (env.QSTASH_URL?.trim() || "https://qstash.upstash.io").replace(/\/+$/, "") };
}

/** Throws when QStash did not take the message. */
export async function sendMessage({ path, body, retries, deduplicationId, delaySeconds }: QueueMessage, origin: string, config: QueueConfig, fetchImpl: typeof fetch = fetch): Promise<void> {
  const response = await fetchImpl(`${config.url}/v2/publish/${origin}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.token}`,
      "Content-Type": "application/json",
      "Upstash-Method": "POST",
      "Upstash-Retries": String(retries),
      ...(deduplicationId ? { "Upstash-Deduplication-Id": deduplicationId } : {}),
      ...(delaySeconds ? { "Upstash-Delay": `${delaySeconds}s` } : {}),
      "Upstash-Forward-Authorization": `Bearer ${config.cronSecret}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) throw new Error(`QStash did not take the next step (${response.status})`);
}

/** How long to wait for the route to refuse. It answers only when its work is done, so silence means it is working. */
const DIRECT_WAIT_MS = 3_000;

/** Calls the route on the site itself, for when QStash is down or over its limit. Nothing repeats this call. */
export async function callDirectly({ path, body }: Pick<QueueMessage, "path" | "body">, origin: string, cronSecret: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  try {
    const response = await fetchImpl(`${origin}${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cronSecret}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(DIRECT_WAIT_MS),
    });
    if (!response.ok) throw new Error(`the step route refused (${response.status})`);
  } catch (error) {
    if ((error as Error).name !== "TimeoutError") throw error;
  }
}
