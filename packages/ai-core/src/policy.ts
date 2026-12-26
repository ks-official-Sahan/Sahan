import { isClaudeKeyProvider } from "./claude-keys";
import type { Effort } from "./models";

// Paid use and prompt-training permission (ticket #139, spec 6, 11). Pure: the
// saved values are read from the configuration and passed in. No I/O.

/** What a provider's own terms say about training on what we send. */
export type Verdict = "no" | "may" | "unknown";

export interface TrainingTerms {
  /** The verdict for the provider as this app uses it. Free and paid tiers differ where the terms say so; see note. */
  verdict: Verdict;
  /** The official page read, or null when none was read. */
  url: string | null;
  /** The date the page was read (YYYY-MM-DD). */
  checkedAt: string;
  note: string;
}

const READ = "2026-12-22";

/**
 * Recorded terms per provider id. A provider id missing here is `unknown`, never `no`.
 * Re-read before a change: each row names the page the verdict came from.
 */
export const TRAINING_TERMS: Readonly<Record<string, TrainingTerms>> = {
  gemini: { verdict: "may", url: "https://aistudio.google.com/docs/terms", checkedAt: READ, note: "Unpaid services may be used to improve products; paid use is not. The key's tier is not known here, so the worse one applies." },
  vertex: { verdict: "unknown", url: "https://docs.cloud.google.com/vertex-ai/generative-ai/docs/data-governance", checkedAt: READ, note: "The page covers managed Gemini models and does not name Vertex AI." },
  anthropic: { verdict: "no", url: "https://www.anthropic.com/legal/commercial-terms", checkedAt: READ, note: "Commercial terms: Anthropic may not train models on customer content from Services. Consumer plans are not covered." },
  openai: { verdict: "no", url: "https://openai.com/policies/api-data-usage-policies", checkedAt: READ, note: "API Platform data is not used for training; only an explicit customer opt-in changes that." },
  groq: { verdict: "unknown", url: "https://groq.com/privacy-policy", checkedAt: READ, note: "The governing services agreement was not readable." },
  openrouter: { verdict: "may", url: "https://openrouter.ai/docs/guides/privacy/provider-logging", checkedAt: READ, note: "Some upstream providers may train on prompts; an account setting blocks them and is off by default." },
  "openrouter-2": { verdict: "may", url: "https://openrouter.ai/docs/guides/privacy/provider-logging", checkedAt: READ, note: "As openrouter." },
  nvidia: { verdict: "unknown", url: "https://www.nvidia.com/en-us/agreements/enterprise-software/product-specific-terms-for-ai-products.md", checkedAt: READ, note: "Covers NIM telemetry only; the API Catalog terms were not found." },
  mistral: { verdict: "may", url: "https://help.mistral.ai/en/articles/347617-do-you-use-my-user-data-to-train-your-artificial-intelligence-models", checkedAt: "2026-12-26", note: "API data may train models unless the account opts out in the Mistral console." },
  cloudflare: { verdict: "no", url: "https://developers.cloudflare.com/workers-ai/platform/data-usage/", checkedAt: READ, note: "No-training commitment covers Workers AI customer content." },
  deepseek: { verdict: "unknown", url: "https://cdn.deepseek.com/policies/en-US/deepseek-open-platform-terms-of-service.html", checkedAt: READ, note: "The consumer privacy policy allows training; the API data clause was not found." },
  xai: { verdict: "unknown", url: null, checkedAt: READ, note: "The official pages could not be read." },
  perplexity: { verdict: "no", url: "https://www.perplexity.ai/hub/legal/perplexity-api-terms-of-service", checkedAt: READ, note: "Section 2.3.3 bars training on API customer content; it also applies to API free-trial access (section 10.4)." },
  omniroute: { verdict: "unknown", url: null, checkedAt: READ, note: "A self-hosted gateway: upstream providers decide. No official page found." },
  custom: { verdict: "unknown", url: null, checkedAt: READ, note: "An operator's own endpoint." },
  voyage: { verdict: "may", url: "https://docs.voyageai.com/docs/faq", checkedAt: READ, note: "Used for training unless opted out; opting out needs a payment method. Search only, never in a chain." },
};

const UNKNOWN_TERMS: TrainingTerms = { verdict: "unknown", url: null, checkedAt: READ, note: "No terms recorded for this provider." };

export function trainingTerms(id: string): TrainingTerms {
  // Both Claude keys are one vendor's terms (claude-keys.ts).
  const key = isClaudeKeyProvider(id) ? "anthropic" : id;
  return Object.hasOwn(TRAINING_TERMS, key) ? TRAINING_TERMS[key]! : UNKNOWN_TERMS;
}

/** Paid use for one provider: the saved value, or the environment's answer when nothing is saved. */
export function paidFor(
  config: { providers?: Record<string, { paidUse?: boolean; enabled?: boolean } | undefined> } | undefined,
  id: string,
  envAllowed: boolean,
): boolean {
  return config?.providers?.[id]?.paidUse ?? envAllowed;
}

/**
 * Whether chat may send visitors' messages to a provider. `ok`: no decision needed.
 * `warning`: already answering (see chainCandidates in adapters.ts), no decision yet.
 * `blocked`: a developer must allow it. `unknown` is gated like `may`.
 */
export function trainingGate(input: { verdict: Verdict; decision: boolean | undefined; answeringAtRelease: boolean }): "ok" | "warning" | "blocked" {
  // An explicit answer always wins, in both directions.
  if (input.decision === false) return "blocked";
  if (input.decision === true) return "ok";
  if (input.verdict === "no") return "ok";
  // shortcut: a key added to the environment after release looks the same as an old one, so it also warns; upgrade by recording the release time per provider.
  return input.answeringAtRelease ? "warning" : "blocked";
}

/** The model and effort a blog or chat chain uses for Claude once a developer has granted it paid use in the admin panel. */
export const CLAUDE_DEFAULTS: Readonly<Record<"blog" | "chat", { model: string; effort: Effort }>> = {
  blog: { model: "claude-opus-5-6", effort: "medium" },
  chat: { model: "claude-haiku-5-5", effort: "low" },
};
