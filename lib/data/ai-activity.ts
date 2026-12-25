// The AI request log (one row per attempt) and its daily totals. Written after
// each response by lib/ai/activity/record.ts; read by the Activity page.

export interface AiRequestRowInput {
  requestId: string;
  purpose: string;
  providerId: string;
  /** null when the attempt asked for no model. */
  model: string | null;
  effort: string | null;
  result: "ok" | "failed" | "cancelled";
  errorClass: string | null;
  ms: number;
  inputTokens: number | null;
  outputTokens: number | null;
  estimated: boolean;
  /** Estimated cost fixed when the attempt ran, in whole millionths of a US dollar; null when unpriced. */
  costMicros: number | null;
  /** When the attempt ran. Set by the writer, so a row saved later from the queue (lib/neon/outbox.ts) keeps its time. Default: now. */
  createdAt?: Date;
}

export interface AiUsageTotalInput {
  /** UTC day, YYYY-MM-DD. */
  day: string;
  providerId: string;
  /** "" when no model was known: a primary key cannot be null. */
  model: string;
  purpose: string;
  requests: number;
  failures: number;
  inputTokens: number;
  outputTokens: number;
  /** Estimated cost of the priced attempts, in millionths of a US dollar. */
  costMicros: number;
  ms: number;
  unpriced: number;
}

export interface AiUsageDayRow {
  /** UTC day, YYYY-MM-DD. */
  day: string;
  providerId: string;
  /** "" when no model was known. */
  model: string;
  purpose: string;
  requests: number;
  failures: number;
  inputTokens: number;
  outputTokens: number;
  costMicros: number;
  unpriced: number;
  ms: number;
}

export interface AiRequestView {
  id: string;
  requestId: string;
  purpose: string;
  providerId: string;
  model: string | null;
  effort: string | null;
  result: string;
  errorClass: string | null;
  ms: number;
  inputTokens: number | null;
  outputTokens: number | null;
  estimated: boolean;
  /** Whole millionths of a US dollar, or null while the attempt is unpriced. Converted from BigInt in the repository. */
  costMicros: number | null;
  createdAt: Date;
}

export interface AiRequestFilter {
  providerId?: string;
  model?: string;
  purpose?: string;
  result?: string;
  /** Keyset cursor: the last row of the previous page. */
  before?: { createdAt: Date; id: string };
}

export interface AiActivityRepo {
  /** Inserts the attempts and upserts each day's totals. */
  record(requests: readonly AiRequestRowInput[], totals: readonly AiUsageTotalInput[]): Promise<void>;
  list(filter: AiRequestFilter, take: number): Promise<AiRequestView[]>;
  /** Daily totals for UTC days from `fromDay` to `toDay` (both inclusive), grouped by day, provider, model and purpose. One query. */
  usageBetween(fromDay: string, toDay: string): Promise<AiUsageDayRow[]>;
  /** Deletes up to `batch` request rows older than `before`; returns how many. */
  pruneRequestsBefore(before: Date, batch: number): Promise<number>;
  /** Deletes daily totals for days before `day` (UTC midnight); returns how many. */
  pruneUsageBefore(day: Date): Promise<number>;
}
