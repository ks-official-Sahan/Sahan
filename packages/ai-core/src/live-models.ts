import { z } from "zod";

import { isClaudeKeyProvider, refusedClaudeKey } from "./claude-keys";

// A provider's live model list (#138). Read on the server with the provider's own
// credential. The response is untrusted: it is size-capped, parsed with zod, and
// each id and label is checked and length-capped. Only ids and labels are kept.
// Errors are classes only, never a message that could echo the key or the response.

export const LIVE_LIST_LIMITS = { maxModels: 1000, maxIdLength: 120, maxLabelLength: 120, maxBytes: 2 * 1024 * 1024, timeoutMs: 8_000 } as const;

const ID = /^[A-Za-z0-9._:/@-]+$/;

export type LiveListError = "timeout" | "network" | "http" | "too_large" | "unreadable";

export type LiveListEndpointKey =
  | "ANTHROPIC_API_KEY"
  | "ANTHROPIC_API_KEY_2"
  | "GEMINI_API_KEY"
  | "NVIDIA_API_KEY"
  | "OPENAI_API_KEY"
  | "GROQ_API_KEY"
  | "MISTRAL_API_KEY"
  | "XAI_API_KEY"
  | "DEEPSEEK_API_KEY"
  | "OPENROUTER_API_KEY";

export interface LiveListEndpoint {
  /** The environment name of the provider's key, the same one the adapter reads. */
  keyVar: LiveListEndpointKey;
  url: string;
  headers: (credential: string) => Record<string, string>;
  shape: "data" | "gemini";
}

const bearer = (key: string) => ({ authorization: `Bearer ${key}` });

/**
 * Providers with a list endpoint, on the same hosts the adapters and the key check use.
 * OpenRouter and NVIDIA answer their list to any key: the list shows what they offer,
 * and proves nothing about the key.
 */
export const LIVE_LIST_ENDPOINTS: Readonly<Record<string, LiveListEndpoint>> = {
  anthropic: {
    keyVar: "ANTHROPIC_API_KEY",
    url: "https://api.anthropic.com/v1/models?limit=100",
    headers: (key) => ({ "x-api-key": key, "anthropic-version": "2023-06-01" }),
    shape: "data",
  },
  "anthropic-2": {
    keyVar: "ANTHROPIC_API_KEY_2",
    url: "https://api.anthropic.com/v1/models?limit=100",
    headers: (key) => ({ "x-api-key": key, "anthropic-version": "2023-06-01" }),
    shape: "data",
  },
  gemini: {
    keyVar: "GEMINI_API_KEY",
    url: "https://generativelanguage.googleapis.com/v1beta/models?pageSize=100",
    headers: (key) => ({ "x-goog-api-key": key }),
    shape: "gemini",
  },
  nvidia: { keyVar: "NVIDIA_API_KEY", url: "https://integrate.api.nvidia.com/v1/models", headers: bearer, shape: "data" },
  openai: { keyVar: "OPENAI_API_KEY", url: "https://api.openai.com/v1/models", headers: bearer, shape: "data" },
  groq: { keyVar: "GROQ_API_KEY", url: "https://api.groq.com/openai/v1/models", headers: bearer, shape: "data" },
  mistral: { keyVar: "MISTRAL_API_KEY", url: "https://api.mistral.ai/v1/models", headers: bearer, shape: "data" },
  xai: { keyVar: "XAI_API_KEY", url: "https://api.x.ai/v1/models", headers: bearer, shape: "data" },
  deepseek: { keyVar: "DEEPSEEK_API_KEY", url: "https://api.deepseek.com/v1/models", headers: bearer, shape: "data" },
  openrouter: { keyVar: "OPENROUTER_API_KEY", url: "https://openrouter.ai/api/v1/models", headers: bearer, shape: "data" },
};

/** A live model: its id and a label (the provider's name when it sends one, else the id). */
export interface ParsedModel {
  id: string;
  label: string;
}

const dataShape = z.object({ data: z.array(z.object({ id: z.string(), name: z.string().optional() }).loose()) }).loose();
const geminiShape = z.object({ models: z.array(z.object({ name: z.string(), displayName: z.string().optional() }).loose()) }).loose();

const clean = (text: string | undefined, max: number): string | null => {
  const value = text?.trim();
  return value && value.length <= max ? value : null;
};

/** Valid, de-duplicated models in the order given, at most `maxModels`. Bad entries are dropped, not the whole list. */
export function parseLiveList(shape: LiveListEndpoint["shape"], body: unknown): ParsedModel[] | null {
  const raw: Array<{ id: string; label?: string }> = [];
  if (shape === "gemini") {
    const parsed = geminiShape.safeParse(body);
    if (!parsed.success) return null;
    for (const model of parsed.data.models) raw.push({ id: model.name.replace(/^models\//, ""), label: model.displayName });
  } else {
    const parsed = dataShape.safeParse(body);
    if (!parsed.success) return null;
    for (const model of parsed.data.data) raw.push({ id: model.id, label: model.name });
  }
  const models = new Map<string, ParsedModel>();
  for (const entry of raw) {
    if (models.size >= LIVE_LIST_LIMITS.maxModels) break;
    if (entry.id.length === 0 || entry.id.length > LIVE_LIST_LIMITS.maxIdLength || !ID.test(entry.id)) continue;
    if (models.has(entry.id)) continue;
    models.set(entry.id, { id: entry.id, label: clean(entry.label, LIVE_LIST_LIMITS.maxLabelLength) ?? entry.id });
  }
  return [...models.values()];
}

type CappedBody = { ok: true; text: string } | { ok: false };

async function readCapped(response: Response, maxBytes: number): Promise<CappedBody> {
  if (!response.body) return { ok: true, text: "" };
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return { ok: false };
    }
    text += decoder.decode(value, { stream: true });
  }
  return { ok: true, text: text + decoder.decode() };
}

export type LiveListResult = { ok: true; models: ParsedModel[] } | { ok: false; error: LiveListError };

/**
 * Fetches a provider's list with `fetchImpl` (the app passes guardedFetch for saved
 * origins). Never throws, never returns the credential or a provider's message.
 */
export async function fetchLiveList(
  providerId: string,
  credential: string,
  fetchImpl: typeof fetch,
  limits: { timeoutMs: number; maxBytes: number } = LIVE_LIST_LIMITS,
): Promise<LiveListResult> {
  const endpoint = Object.hasOwn(LIVE_LIST_ENDPOINTS, providerId) ? LIVE_LIST_ENDPOINTS[providerId] : undefined;
  if (!endpoint) return { ok: false, error: "unreadable" };
  // A subscription token is never sent to the API (claude-keys.ts).
  if (isClaudeKeyProvider(providerId) && refusedClaudeKey(credential)) return { ok: false, error: "unreadable" };
  let response: Response;
  try {
    response = await fetchImpl(endpoint.url, { headers: endpoint.headers(credential), signal: AbortSignal.timeout(limits.timeoutMs), redirect: "manual" });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return { ok: false, error: timedOut ? "timeout" : "network" };
  }
  if (!response.ok) return { ok: false, error: "http" };
  let body: CappedBody;
  try {
    body = await readCapped(response, limits.maxBytes);
  } catch {
    return { ok: false, error: "network" };
  }
  if (!body.ok) return { ok: false, error: "too_large" };
  let json: unknown;
  try {
    json = JSON.parse(body.text);
  } catch {
    return { ok: false, error: "unreadable" };
  }
  const models = parseLiveList(endpoint.shape, json);
  return models ? { ok: true, models } : { ok: false, error: "unreadable" };
}
