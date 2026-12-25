import "server-only";

import { providerOn, type AiConfig } from "@sahan-sac/ai-core/config";
import { ceilingUse, effectiveStrict, type StrictLimits } from "@sahan-sac/ai-core/strict-limits";
import { z } from "zod";

import { strictReserve } from "@/lib/ai/strict/reserve";
import { voyageDeps, type VoyageDeps } from "@/lib/ai/voyage";
import { log } from "@/lib/log";

// The only code that calls Voyage (#171, #172). The key, a developer's permission and the
// reservation in the strict limit are checked inside `embed`, so no caller can skip them.
// API: https://docs.voyageai.com/reference/embeddings-api

/** Also stored with each vector. Every model and dimension change needs a new value here, or old and new vectors get mixed. */
export const VOYAGE_MODEL = "voyage-4-lite";
export const VOYAGE_DIMENSIONS = 1024;

const ENDPOINT = "https://api.voyageai.com/v1/embeddings";
/** Room per text for the instruction Voyage adds ("Represent the document for retrieval: ") and its special tokens. */
const TOKENS_PER_TEXT = 64;
/** The part of every limit that preparing the Knowledge may use. The rest is kept for visitors' questions. */
const DOCUMENT_SHARE = 0.8;
const TEXT_REFUSED = new Set([400, 413, 422]);

export type VoyageUnavailable = "no_key" | "not_allowed" | "unreadable";
export type VoyageFailure =
  | VoyageUnavailable
  /** The strict limit refused the reservation, so nothing was sent. */
  | "limit_reached"
  /** Voyage answered 429. */
  | "rate_limited"
  /** Voyage answered another 4xx: the key or the request. */
  | "rejected"
  | "timed_out"
  | "failed"
  | "bad_reply";

export type EmbedResult =
  /** One entry per text, in order. Null where the reply had no usable vector for it; never all null. Vectors have length 1, so a dot product is their cosine. */
  | { ok: true; vectors: (number[] | null)[] }
  /** `textRefused`: Voyage refused what was sent, not the key, so another text may pass. */
  | { ok: false; reason: VoyageFailure; textRefused?: true };

export interface EmbedInput {
  /** Must have passed the secret filter already: this sends them as they are. */
  texts: readonly string[];
  /** `query` for a visitor's question, `document` for the Knowledge, which may use only part of the limits. */
  type: "query" | "document";
  timeoutMs: number;
}

const callFor = (texts: readonly string[]) => ({ prompt: { system: "", user: texts.join("") }, maxTokens: texts.length * TOKENS_PER_TEXT });

/** The most tokens these texts can cost: what `embed` reserves. A token is never shorter than a byte. */
export function tokenBound(texts: readonly string[]): number {
  return ceilingUse(callFor(texts))!.tokens;
}

/** Null when Voyage may be used. Sends and reserves nothing. */
export async function voyageUnavailable(deps: Pick<VoyageDeps, "access"> = voyageDeps): Promise<VoyageUnavailable | null> {
  return unavailable(await deps.access());
}

function unavailable({ key, config }: { key: string | null; config: AiConfig | null }): VoyageUnavailable | null {
  if (!key) return "no_key";
  if (!config) return "unreadable";
  return providerOn(config, "voyage") ? null : "not_allowed";
}

/** The configuration with Voyage's limits lowered to the share that preparing may use. */
function forDocuments(config: AiConfig): AiConfig {
  const limits = effectiveStrict(config.limits?.strict?.voyage, "voyage")!;
  // A limit of 1 request cannot be shared, so it stays.
  const share = (value: number | undefined) => (value === undefined ? undefined : Math.max(1, Math.floor(value * DOCUMENT_SHARE)));
  const lowered: StrictLimits = { ...limits };
  for (const kind of ["minute", "day", "month", "total"] as const) {
    const pair = limits[kind];
    if (pair) lowered[kind] = { requests: share(pair.requests), tokens: share(pair.tokens) };
  }
  return { ...config, limits: { ...config.limits, strict: { ...config.limits?.strict, voyage: lowered } } };
}

const replySchema = z.object({
  data: z.array(z.object({ index: z.number().int(), embedding: z.unknown() })),
});
const usageSchema = z.object({ usage: z.object({ total_tokens: z.number().int().nonnegative() }) });
const vectorSchema = z.array(z.number().finite()).length(VOYAGE_DIMENSIONS);

/** Vectors for the texts. Never throws, and a failure never carries Voyage's own message. */
export async function embed({ texts, type, timeoutMs }: EmbedInput, deps: VoyageDeps = voyageDeps): Promise<EmbedResult> {
  if (texts.length === 0) return { ok: true, vectors: [] };
  const fail = (reason: VoyageFailure, status?: number): EmbedResult => {
    // The code and status only: an error's message can hold the key or the text.
    log.warn("voyage request failed", { reason, type, ...(status ? { status } : {}) });
    return { ok: false, reason, ...(status && TEXT_REFUSED.has(status) ? { textRefused: true } : {}) };
  };

  let settle: (usage: { inputTokens: number; outputTokens: number }) => unknown;
  let key: string;
  let settling: Promise<unknown> = Promise.resolve();
  try {
    const access = await deps.access();
    const reason = unavailable(access);
    if (reason) return { ok: false, reason };
    key = access.key!;
    const config = type === "document" ? forDocuments(access.config!) : access.config!;
    const reserve = strictReserve({ config, repo: deps.strict, now: deps.now, schedule: (task) => void (settling = task()) });
    const reserved = await reserve({ provider: "voyage", ...callFor(texts) });
    if (!reserved.ok) return { ok: false, reason: "limit_reached" };
    settle = reserved.settle;
  } catch {
    // Not counted, so not sent.
    return fail("failed");
  }

  // From here the reservation stays, whatever happens, unless Voyage says what it used.
  let body: unknown;
  try {
    const response = await deps.fetch(ENDPOINT, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ input: texts, model: VOYAGE_MODEL, input_type: type, output_dimension: VOYAGE_DIMENSIONS }),
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      void response.body?.cancel().catch(() => undefined);
      return fail(response.status === 429 ? "rate_limited" : response.status < 500 ? "rejected" : "failed", response.status);
    }
    body = await response.json();
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    return fail(name === "TimeoutError" || name === "AbortError" ? "timed_out" : name === "SyntaxError" ? "bad_reply" : "failed");
  }

  const usage = usageSchema.safeParse(body);
  if (usage.success) {
    await settle({ inputTokens: usage.data.usage.total_tokens, outputTokens: 0 });
    await settling;
  }

  const reply = replySchema.safeParse(body);
  if (!reply.success) return fail("bad_reply");
  const vectors: (number[] | null)[] = texts.map(() => null);
  for (const { index, embedding } of reply.data.data) {
    const vector = vectorSchema.safeParse(embedding);
    if (index >= 0 && index < vectors.length && vector.success) vectors[index] = vector.data;
  }
  return vectors.some(Boolean) ? { ok: true, vectors } : fail("bad_reply");
}
