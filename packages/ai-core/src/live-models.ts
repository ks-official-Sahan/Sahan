import { z } from "zod";

// A provider's live model list (#138). Read on the server with the provider's own
// credential. The response is untrusted: it is size-capped, parsed with zod, and
// each id is checked and length-capped. Errors are classes only, never a message
// that could echo the key or the response.

export const LIVE_LIST_LIMITS = { maxModels: 200, maxIdLength: 120, maxBytes: 512 * 1024, timeoutMs: 8_000 } as const;

const ID = /^[A-Za-z0-9._:/-]+$/;

export type LiveListError = "timeout" | "network" | "http" | "too_large" | "unreadable";

export interface LiveListEndpoint {
  /** The environment name of the provider's key, the same one the adapter reads. */
  keyVar: "ANTHROPIC_API_KEY" | "GEMINI_API_KEY" | "NVIDIA_API_KEY";
  url: string;
  headers: (credential: string) => Record<string, string>;
  shape: "data" | "gemini";
}

/** Providers with a list endpoint. Others have none: the built-in list stands alone. */
export const LIVE_LIST_ENDPOINTS: Readonly<Record<string, LiveListEndpoint>> = {
  anthropic: {
    keyVar: "ANTHROPIC_API_KEY",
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
  nvidia: {
    keyVar: "NVIDIA_API_KEY",
    url: "https://integrate.api.nvidia.com/v1/models",
    headers: (key) => ({ authorization: `Bearer ${key}` }),
    shape: "data",
  },
};

const dataShape = z.object({ data: z.array(z.object({ id: z.string() }).loose()) }).loose();
const geminiShape = z.object({ models: z.array(z.object({ name: z.string() }).loose()) }).loose();

/** Valid, de-duplicated ids, in the order given, at most `maxModels`. Bad entries are dropped, not the whole list. */
export function parseLiveList(shape: LiveListEndpoint["shape"], body: unknown): string[] | null {
  const parsed = shape === "gemini" ? geminiShape.safeParse(body) : dataShape.safeParse(body);
  if (!parsed.success) return null;
  const raw = shape === "gemini" ? (parsed.data as z.infer<typeof geminiShape>).models.map((m) => m.name.replace(/^models\//, "")) : (parsed.data as z.infer<typeof dataShape>).data.map((m) => m.id);
  const ids = new Set<string>();
  for (const id of raw) {
    if (id.length > 0 && id.length <= LIVE_LIST_LIMITS.maxIdLength && ID.test(id)) ids.add(id);
    if (ids.size >= LIVE_LIST_LIMITS.maxModels) break;
  }
  return [...ids];
}

async function readCapped(response: Response, maxBytes: number): Promise<string | "too_large"> {
  if (!response.body) return "";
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
      return "too_large";
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

export type LiveListResult = { ok: true; ids: string[] } | { ok: false; error: LiveListError };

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
  const endpoint = LIVE_LIST_ENDPOINTS[providerId];
  if (!endpoint) return { ok: false, error: "unreadable" };
  let response: Response;
  try {
    response = await fetchImpl(endpoint.url, { headers: endpoint.headers(credential), signal: AbortSignal.timeout(limits.timeoutMs), redirect: "manual" });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return { ok: false, error: timedOut ? "timeout" : "network" };
  }
  if (!response.ok) return { ok: false, error: "http" };
  let text: string;
  try {
    text = await readCapped(response, limits.maxBytes);
  } catch {
    return { ok: false, error: "network" };
  }
  if (text === "too_large") return { ok: false, error: "too_large" };
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return { ok: false, error: "unreadable" };
  }
  const ids = parseLiveList(endpoint.shape, body);
  return ids ? { ok: true, ids } : { ok: false, error: "unreadable" };
}
