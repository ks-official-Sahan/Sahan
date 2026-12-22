import { isClaudeKeyProvider, refusedClaudeKey } from "./claude-keys";

export { CLAUDE_KEY_PROVIDERS, SUBSCRIPTION_TOKEN_REASON, claudeEnvRefusal, isClaudeKeyProvider, refusedClaudeKey } from "./claude-keys";

// Saved provider credentials, as data (spec section 5). Pure: no database, no
// environment reads, no network except through the fetch it is given. Each
// provider declares its fields; a saved set replaces the environment's set for
// that provider completely (applySavedSet), so the two are never mixed.

export interface CredentialField {
  /** The environment variable name; also the key in a saved set. */
  readonly name: string;
  readonly label: string;
  /** Shown only as its last 4 characters, and never to a super admin. */
  readonly secret: boolean;
  readonly required: boolean;
  /** An address: https and a public host are checked on save and before use. */
  readonly address: boolean;
}

const key = (name: string, label: string): CredentialField => ({ name, label, secret: true, required: true, address: false });
const text = (name: string, label: string): CredentialField => ({ name, label, secret: false, required: true, address: false });
const address = (name: string, label: string, required = false): CredentialField => ({ name, label, secret: false, required, address: true });

/** Fields per provider id. Voyage is an optional search provider, never in a chain. */
export const CREDENTIAL_SPECS: Readonly<Record<string, readonly CredentialField[]>> = {
  anthropic: [key("ANTHROPIC_API_KEY", "API key"), address("ANTHROPIC_BASE_URL", "Base address")],
  openai: [key("OPENAI_API_KEY", "API key"), address("OPENAI_BASE_URL", "Base address")],
  gemini: [key("GEMINI_API_KEY", "API key")],
  openrouter: [key("OPENROUTER_API_KEY", "API key")],
  "openrouter-2": [key("OPENROUTER_API_KEY_2", "API key")],
  // The second key has no address: it always talks to api.anthropic.com (claude-keys.ts).
  "anthropic-2": [key("ANTHROPIC_API_KEY_2", "API key")],
  nvidia: [key("NVIDIA_API_KEY", "API key")],
  omniroute: [key("OMNIROUTE_API_KEY", "Gateway key"), address("OMNIROUTE_BASE_URL", "Gateway address", true)],
  groq: [key("GROQ_API_KEY", "API key")],
  mistral: [key("MISTRAL_API_KEY", "API key")],
  cloudflare: [key("CLOUDFLARE_AI_API_TOKEN", "API token"), text("CLOUDFLARE_ACCOUNT_ID", "Account ID")],
  deepseek: [key("DEEPSEEK_API_KEY", "API key")],
  xai: [key("XAI_API_KEY", "API key")],
  perplexity: [key("PERPLEXITY_API_KEY", "API key")],
  custom: [address("AI_CUSTOM_BASE_URL", "Base address", true), { name: "AI_CUSTOM_API_KEY", label: "API key", secret: true, required: false, address: false }],
  vertex: [
    text("GOOGLE_CLIENT_EMAIL", "Service account email"),
    { name: "GOOGLE_PRIVATE_KEY", label: "Private key", secret: true, required: true, address: false },
    text("GOOGLE_CLOUD_PROJECT", "Project ID"),
    address("GOOGLE_TOKEN_URI", "Token address"),
  ],
  voyage: [key("VOYAGE_API_KEY", "API key")],
};

export const SEARCH_PROVIDER_IDS = ["voyage"] as const;

export function credentialFieldsOf(providerId: string): readonly CredentialField[] {
  return CREDENTIAL_SPECS[providerId] ?? [];
}

/** Service-account keys are often stored on one line with a literal backslash-n. */
export function normalizePrivateKey(value: string): string {
  return value.replace(/\\n/g, "\n").trim();
}

/**
 * The environment with this provider's declared fields replaced by the saved set:
 * a field the saved set lacks becomes unset, so nothing from the environment leaks in.
 */
export function applySavedSet<E extends object>(env: E, providerId: string, values: Readonly<Record<string, string | undefined>>): E {
  const next: Record<string, string | undefined> = { ...(env as Record<string, string | undefined>) };
  for (const field of credentialFieldsOf(providerId)) next[field.name] = values[field.name];
  return next as E;
}

export type CheckStatus = "ok" | "failed" | "not_checked";
export interface CredentialCheck {
  status: CheckStatus;
  /** A class only: "ok", "not_checked", "network", "timeout" or "http_<status>". Never a provider's message. */
  reason: string;
}

interface CheckEndpoint {
  url: string;
  headers: (key: string) => Record<string, string>;
}

const bearer = (key: string) => ({ authorization: `Bearer ${key}` });

/** Free endpoints that reject a wrong key. NVIDIA is left out: its list is public. A provider not listed here is "not checked"; no endpoint is invented. */
const CHECK_ENDPOINTS: Readonly<Record<string, CheckEndpoint>> = {
  anthropic: { url: "https://api.anthropic.com/v1/models", headers: (key) => ({ "x-api-key": key, "anthropic-version": "2023-06-01" }) },
  "anthropic-2": { url: "https://api.anthropic.com/v1/models", headers: (key) => ({ "x-api-key": key, "anthropic-version": "2023-06-01" }) },
  openai: { url: "https://api.openai.com/v1/models", headers: bearer },
  gemini: { url: "https://generativelanguage.googleapis.com/v1beta/models", headers: (key) => ({ "x-goog-api-key": key }) },
  groq: { url: "https://api.groq.com/openai/v1/models", headers: bearer },
  mistral: { url: "https://api.mistral.ai/v1/models", headers: bearer },
  xai: { url: "https://api.x.ai/v1/models", headers: bearer },
  deepseek: { url: "https://api.deepseek.com/v1/models", headers: bearer },
  openrouter: { url: "https://openrouter.ai/api/v1/auth/key", headers: bearer },
  "openrouter-2": { url: "https://openrouter.ai/api/v1/auth/key", headers: bearer },
};

const CHECK_TIMEOUT_MS = 5_000;

/**
 * The free key check: one GET to the provider's own listing, the key in a header,
 * redirects refused, a short timeout. A set with an address is never checked: the
 * key would be sent to the operator's address, and that is not what a check proves.
 */
export async function checkCredential(providerId: string, values: Readonly<Record<string, string | undefined>>, fetchImpl: typeof fetch, timeoutMs = CHECK_TIMEOUT_MS): Promise<CredentialCheck> {
  const fields = credentialFieldsOf(providerId);
  const endpoint = CHECK_ENDPOINTS[providerId];
  const hasAddress = fields.some((field) => field.address && values[field.name]);
  const secret = fields.find((field) => field.secret && field.required);
  const key = secret ? values[secret.name] : undefined;
  // A subscription token is never sent to a check (claude-keys.ts).
  const refused = isClaudeKeyProvider(providerId) && refusedClaudeKey(key) !== null;
  if (!endpoint || hasAddress || !key || refused) return { status: "not_checked", reason: "not_checked" };
  try {
    const response = await fetchImpl(endpoint.url, {
      method: "GET",
      headers: endpoint.headers(key),
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status >= 200 && response.status < 300) return { status: "ok", reason: "ok" };
    return { status: "failed", reason: `http_${response.status}` };
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return { status: "failed", reason: timedOut ? "timeout" : "network" };
  }
}
