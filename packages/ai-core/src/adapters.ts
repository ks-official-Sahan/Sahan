import { builtInModels } from "./catalog";
import { CLAUDE_API_URL, claudeKeyMissing } from "./claude-keys";
import { resolveChain, type AiConfig, type ChainCandidate, type ChainEntry, type ChainSkip } from "./config";
import { candidatesFromChain, chainFor, chainKey, type ChainFacts, type ChainItem, type ProviderFact } from "./chain";
import { trainingTerms } from "./policy";
import type { UsageInput } from "./limits";
import type { AiEnv } from "./env";
import { paidAllowed, textModels, vertexConfigured, type Effort, type TextPurpose } from "./models";
import {
  anthropicProvider,
  createAiService,
  geminiProvider,
  openAiCompatibleProvider,
  openRouterProvider,
  vertexProvider,
  type AiProvider,
  type AiRecorder,
  type AiReserve,
  runReport,
} from "./providers";

// The provider registry (adapter pattern): each adapter knows the env
// variables it needs (its guard), whether it costs money, and how to build its
// AiProvider. A chain for a purpose is the configured adapters in order;
// createAiService() then runs it as a chain of responsibility, passing the
// request to the next provider whenever one fails.
//
// Order: AI_PROVIDER_ORDER_BLOG / AI_PROVIDER_ORDER_CHAT, else
// AI_PROVIDER_ORDER, else DEFAULT_ORDER. An explicit order lists exactly the
// providers that run, keeps that order (speed no longer reorders it), and
// still never runs a paid provider without AI_ALLOW_PAID. With the default
// order, paid providers are last resorts.

export interface AdapterContext {
  env: AiEnv;
  purpose: TextPurpose;
  fetch?: typeof fetch;
  /** A saved chain entry's model (every adapter) and effort (only a model that accepts one; see catalog.ts). */
  override?: { model?: string; effort?: Effort; /** A saved entry that costs money and passed the paid rule (config.ts). */ paid?: boolean };
}

export interface ProviderAdapter {
  /** Lowercase id used in AI_PROVIDER_ORDER. */
  readonly id: string;
  readonly label: string;
  /** Per model, when the cost depends on the model (a paid route, a paid OpenRouter id). Defaults to `paid`. */
  paidModel?(env: AiEnv, model: string): boolean;
  /**
   * Purposes it joins under the default order; unset means all. An explicit
   * AI_PROVIDER_ORDER(_BLOG|_CHAT) still adds it anywhere it is listed.
   */
  readonly defaultPurposes?: readonly TextPurpose[];
  /**
   * Costs money: runs only with AI_ALLOW_PAID. `purpose` is set when the
   * answer can differ per purpose; without it, true when any purpose is paid.
   */
  paid(env: AiEnv, purpose?: TextPurpose): boolean;
  /** Env variable names still missing; empty means configured. Never values. */
  missing(env: AiEnv): string[];
  create(context: AdapterContext): AiProvider;
}

/** `${PURPOSE}_${PROVIDER}_MODEL`, then `${PROVIDER}_MODEL`, then the default. */
function modelFor(env: AiEnv, provider: string, purpose: TextPurpose, fallback: Record<TextPurpose, string>): string {
  const record = env as unknown as Record<string, string | undefined>;
  return record[`${purpose.toUpperCase()}_${provider}_MODEL`] || record[`${provider}_MODEL`] || fallback[purpose];
}

const need = (env: AiEnv, ...names: Array<keyof AiEnv>): string[] => names.filter((name) => !env[name]) as string[];

/**
 * Defaults for the free-tier adapters that take an id per purpose. The blog
 * writes long JSON, so it gets the larger model; chat gets the faster one.
 */
export const FREE_TEXT_MODELS = {
  // OmniRoute's own alias: its "best free" combo, which only routes to free providers.
  omniroute: { blog: "auto/best-free", chat: "auto/best-free" },
  groq: { blog: "openai/gpt-oss-120b", chat: "openai/gpt-oss-20b" },
  mistral: { blog: "mistral-medium-latest", chat: "mistral-small-latest" },
  cloudflare: { blog: "@cf/openai/gpt-oss-120b", chat: "@cf/openai/gpt-oss-20b" },
} as const satisfies Record<string, Record<TextPurpose, string>>;

/**
 * Defaults for the paid adapters. Model names change often: set the
 * provider's *_MODEL variable rather than relying on these.
 */
export const PAID_TEXT_MODELS = {
  openai: { blog: "gpt-5-mini", chat: "gpt-5-nano" },
  anthropic: { blog: "claude-sonnet-5-5", chat: "claude-haiku-4-5-20251001" },
  deepseek: { blog: "deepseek-chat", chat: "deepseek-chat" },
  xai: { blog: "grok-3-mini", chat: "grok-3-mini" },
  perplexity: { blog: "sonar", chat: "sonar" },
} as const satisfies Record<string, Record<TextPurpose, string>>;

/** An OpenAI-compatible paid API with a key, a fixed base URL and a model per purpose. */
function compatibleAdapter(spec: {
  id: keyof typeof PAID_TEXT_MODELS;
  label: string;
  envPrefix: string;
  keyVar: keyof AiEnv;
  baseUrl: string;
  baseUrlVar?: keyof AiEnv;
}): ProviderAdapter {
  return {
    id: spec.id,
    label: spec.label,
    paid: () => true,
    missing: (env) => need(env, spec.keyVar),
    create: ({ env, purpose, fetch, override }) =>
      openAiCompatibleProvider({
        name: spec.id,
        apiKey: env[spec.keyVar] as string,
        baseUrl: (spec.baseUrlVar && (env[spec.baseUrlVar] as string | undefined)) || spec.baseUrl,
        model: override?.model ?? modelFor(env, spec.envPrefix, purpose, PAID_TEXT_MODELS[spec.id]),
        fetch,
      }),
  };
}

/**
 * OMNIROUTE_BASE_URL as the gateway's `/v1` base, or null when unset or unsafe.
 * https only, except plain http on localhost for a gateway on the same machine;
 * never credentials in the URL.
 */
export function omniRouteBaseUrl(env: AiEnv): string | null {
  const raw = env.OMNIROUTE_BASE_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    const local = /^(?:localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname);
    if (url.username || url.password) return null;
    if (!(url.protocol === "https:" || (url.protocol === "http:" && local))) return null;
    const base = `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
    return base.endsWith("/v1") ? base : `${base}/v1`;
  } catch {
    return null;
  }
}

/** An OmniRoute model id that names a free route: `auto/best-free`, `<provider>/<model>:free`. */
export function isFreeRoute(model: string): boolean {
  return /[-:/]free$/i.test(model.trim());
}

/**
 * The OmniRoute model for a purpose. Free only by default: an override that is
 * not a free route counts only with OMNIROUTE_ALLOW_PAID and AI_ALLOW_PAID both
 * on; otherwise the free default replaces it, so the gateway keeps answering
 * for free instead of dropping out of the chain.
 */
export function omniRouteModel(env: AiEnv, purpose: TextPurpose): string {
  const model = modelFor(env, "OMNIROUTE", purpose, FREE_TEXT_MODELS.omniroute);
  return isFreeRoute(model) || (env.OMNIROUTE_ALLOW_PAID && paidAllowed(env)) ? model : FREE_TEXT_MODELS.omniroute[purpose];
}

const PURPOSES: readonly TextPurpose[] = ["blog", "chat"];

/**
 * One Claude API key as a paid entry. A subscription token counts as missing (claude-keys.ts).
 * Only the first key takes ANTHROPIC_BASE_URL; the second always uses the official address, so no
 * environment address can receive it.
 */
const claudeAdapter = (id: string, keyVar: "ANTHROPIC_API_KEY" | "ANTHROPIC_API_KEY_2", label: string, useBaseUrl: boolean): ProviderAdapter => ({
  id,
  label,
  paid: () => true,
  missing: (env) => claudeKeyMissing(env[keyVar], keyVar),
  create: ({ env, purpose, fetch, override }) =>
    anthropicProvider({
      apiKey: env[keyVar]!,
      baseUrl: useBaseUrl ? env.ANTHROPIC_BASE_URL || CLAUDE_API_URL : CLAUDE_API_URL,
      model: override?.model ?? modelFor(env, "ANTHROPIC", purpose, PAID_TEXT_MODELS.anthropic),
      effort: override?.effort,
      fetchImpl: fetch,
      name: id,
    }),
});

const openRouterAdapter = (id: string, keyVar: "OPENROUTER_API_KEY" | "OPENROUTER_API_KEY_2"): ProviderAdapter => ({
  id,
  label: id === "openrouter" ? "OpenRouter" : "OpenRouter (second key)",
  paidModel: (_env, model) => !model.endsWith(":free"),
  // Free models only, unless OPENROUTER_ALLOW_PAID_MODELS: the adapter itself refuses a paid model id.
  paid: () => false,
  missing: (env) => need(env, keyVar),
  create: ({ env, purpose, fetch, override }) =>
    openRouterProvider({
      apiKey: env[keyVar]!,
      model: override?.model ?? textModels(env, purpose).openrouter,
      baseUrl: env.OPENROUTER_BASE_URL,
      // A saved paid entry already passed the paid rule and was confirmed by name.
      allowPaidModels: override?.paid === true || env.OPENROUTER_ALLOW_PAID_MODELS,
      fetch,
      name: id,
    }),
});

export const BUILTIN_ADAPTERS: readonly ProviderAdapter[] = [
  {
    // OmniRoute: a self-hosted gateway that pools many providers' free tiers
    // behind one OpenAI-compatible endpoint and fails over between them. First
    // in the default order, so it leads whenever its address is set. Free only
    // unless OMNIROUTE_ALLOW_PAID (see omniRouteModel); a paid route then
    // counts as paid, so it runs as a last resort like any paid provider.
    id: "omniroute",
    label: "OmniRoute (self-hosted gateway)",
    paidModel: (_env, model) => !isFreeRoute(model),
    paid: (env, purpose) => (purpose ? [purpose] : PURPOSES).some((each) => !isFreeRoute(omniRouteModel(env, each))),
    missing: (env) => (omniRouteBaseUrl(env) ? [] : ["OMNIROUTE_BASE_URL"]),
    create: ({ env, purpose, fetch, override }) =>
      openAiCompatibleProvider({
        name: "omniroute",
        // A gateway may run without keys; the header must still be well formed.
        apiKey: env.OMNIROUTE_API_KEY || "none",
        baseUrl: omniRouteBaseUrl(env)!,
        model: override?.model ?? omniRouteModel(env, purpose),
        fetch,
      }),
  },
  {
    id: "gemini",
    label: "Gemini",
    paid: () => false,
    missing: (env) => need(env, "GEMINI_API_KEY"),
    create: ({ env, purpose, fetch, override }) => geminiProvider({ apiKey: env.GEMINI_API_KEY!, model: override?.model ?? textModels(env, purpose).gemini, fetchImpl: fetch }),
  },
  {
    id: "groq",
    label: "Groq",
    paid: () => false,
    missing: (env) => need(env, "GROQ_API_KEY"),
    create: ({ env, purpose, fetch, override }) =>
      openAiCompatibleProvider({
        name: "groq",
        apiKey: env.GROQ_API_KEY!,
        baseUrl: "https://api.groq.com/openai/v1",
        model: override?.model ?? modelFor(env, "GROQ", purpose, FREE_TEXT_MODELS.groq),
        fetch,
      }),
  },
  openRouterAdapter("openrouter", "OPENROUTER_API_KEY"),
  openRouterAdapter("openrouter-2", "OPENROUTER_API_KEY_2"),
  {
    id: "nvidia",
    label: "NVIDIA",
    paid: () => false,
    missing: (env) => need(env, "NVIDIA_API_KEY"),
    create: ({ env, purpose, fetch, override }) =>
      openAiCompatibleProvider({
        name: "nvidia",
        apiKey: env.NVIDIA_API_KEY!,
        baseUrl: "https://integrate.api.nvidia.com/v1",
        model: override?.model ?? textModels(env, purpose).nvidia,
        fetch,
      }),
  },
  {
    id: "mistral",
    label: "Mistral",
    paid: () => false,
    // The free plan may train on prompts: keep visitors' chat text out unless
    // the operator lists it in AI_PROVIDER_ORDER_CHAT.
    defaultPurposes: ["blog"],
    missing: (env) => need(env, "MISTRAL_API_KEY"),
    create: ({ env, purpose, fetch, override }) =>
      openAiCompatibleProvider({
        name: "mistral",
        apiKey: env.MISTRAL_API_KEY!,
        baseUrl: "https://api.mistral.ai/v1",
        model: override?.model ?? modelFor(env, "MISTRAL", purpose, FREE_TEXT_MODELS.mistral),
        fetch,
      }),
  },
  {
    id: "cloudflare",
    label: "Cloudflare Workers AI",
    paid: () => false,
    missing: (env) => need(env, "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_AI_API_TOKEN"),
    create: ({ env, purpose, fetch, override }) =>
      openAiCompatibleProvider({
        name: "cloudflare",
        apiKey: env.CLOUDFLARE_AI_API_TOKEN!,
        baseUrl: `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(env.CLOUDFLARE_ACCOUNT_ID!)}/ai/v1`,
        model: override?.model ?? modelFor(env, "CLOUDFLARE_AI", purpose, FREE_TEXT_MODELS.cloudflare),
        fetch,
      }),
  },
  compatibleAdapter({ id: "openai", label: "OpenAI", envPrefix: "OPENAI", keyVar: "OPENAI_API_KEY", baseUrl: "https://api.openai.com/v1", baseUrlVar: "OPENAI_BASE_URL" }),
  // Two Claude keys (ticket #151): each its own entry, group and cooldown; they share the model choice, not the address.
  claudeAdapter("anthropic", "ANTHROPIC_API_KEY", "Anthropic (Claude)", true),
  claudeAdapter("anthropic-2", "ANTHROPIC_API_KEY_2", "Claude (second key)", false),
  compatibleAdapter({ id: "deepseek", label: "DeepSeek", envPrefix: "DEEPSEEK", keyVar: "DEEPSEEK_API_KEY", baseUrl: "https://api.deepseek.com/v1" }),
  compatibleAdapter({ id: "xai", label: "xAI (Grok)", envPrefix: "XAI", keyVar: "XAI_API_KEY", baseUrl: "https://api.x.ai/v1" }),
  compatibleAdapter({ id: "perplexity", label: "Perplexity", envPrefix: "PERPLEXITY", keyVar: "PERPLEXITY_API_KEY", baseUrl: "https://api.perplexity.ai" }),
  {
    id: "custom",
    label: "Custom OpenAI-compatible",
    paid: (env) => !env.AI_CUSTOM_FREE,
    missing: (env) => need(env, "AI_CUSTOM_BASE_URL", "AI_CUSTOM_MODEL"),
    create: ({ env, fetch, override }) =>
      openAiCompatibleProvider({
        name: env.AI_CUSTOM_NAME ? `custom:${env.AI_CUSTOM_NAME}` : "custom",
        // A local server may take no key; the header must still be well formed.
        apiKey: env.AI_CUSTOM_API_KEY ?? "none",
        baseUrl: env.AI_CUSTOM_BASE_URL!,
        model: override?.model ?? env.AI_CUSTOM_MODEL!,
        fetch,
      }),
  },
  {
    id: "vertex",
    label: "Vertex AI",
    paid: () => true,
    missing: (env) => (vertexConfigured(env) ? [] : need(env, "GOOGLE_CLIENT_EMAIL", "GOOGLE_PRIVATE_KEY", "GOOGLE_CLOUD_PROJECT")),
    create: ({ env, purpose, fetch, override }) =>
      vertexProvider({
        clientEmail: env.GOOGLE_CLIENT_EMAIL!,
        privateKey: env.GOOGLE_PRIVATE_KEY!,
        tokenUri: env.GOOGLE_TOKEN_URI,
        project: env.GOOGLE_CLOUD_PROJECT!,
        model: override?.model ?? textModels(env, purpose).vertex,
        fetchImpl: fetch,
      }),
  },
];

/** Free tiers first (fastest, most reliable first), paid last. */
export const DEFAULT_ORDER = BUILTIN_ADAPTERS.map((adapter) => adapter.id);

/** The order variable that applies to a purpose, parsed: lowercase ids, no repeats. Null when unset. */
export function configuredOrder(env: AiEnv, purpose: TextPurpose): string[] | null {
  const raw = (purpose === "blog" ? env.AI_PROVIDER_ORDER_BLOG : env.AI_PROVIDER_ORDER_CHAT) ?? env.AI_PROVIDER_ORDER;
  if (!raw) return null;
  const ids = raw.split(",").map((id) => id.trim().toLowerCase()).filter(Boolean);
  return ids.length ? [...new Set(ids)] : null;
}

export type AdapterState = "active" | "not_configured" | "needs_paid" | "not_in_order" | "unknown";

export interface AdapterStatus {
  id: string;
  label: string;
  paid: boolean;
  state: AdapterState;
  /** Position in the chain (0 first) when active. */
  position?: number;
  /** Missing variable names when not configured. */
  missing: string[];
}

/** Every adapter's place for a purpose: in the chain or why not. Pure, no network; for health screens. */
export function providerStatuses(env: AiEnv, purpose: TextPurpose, adapters: readonly ProviderAdapter[] = BUILTIN_ADAPTERS): AdapterStatus[] {
  const order = configuredOrder(env, purpose);
  const ids = order ?? adapters.filter((adapter) => !adapter.defaultPurposes || adapter.defaultPurposes.includes(purpose)).map((adapter) => adapter.id);
  const byId = new Map(adapters.map((adapter) => [adapter.id, adapter]));
  let position = 0;
  const statuses: AdapterStatus[] = [];
  for (const id of ids) {
    const adapter = byId.get(id);
    if (!adapter) {
      statuses.push({ id, label: id, paid: false, state: "unknown", missing: [] });
      continue;
    }
    const missing = adapter.missing(env);
    const paid = adapter.paid(env, purpose);
    const state: AdapterState = missing.length ? "not_configured" : paid && !paidAllowed(env) ? "needs_paid" : "active";
    statuses.push({ id, label: adapter.label, paid, state, missing, ...(state === "active" ? { position: position++ } : {}) });
  }
  for (const adapter of adapters) {
    if (!ids.includes(adapter.id)) {
      statuses.push({ id: adapter.id, label: adapter.label, paid: adapter.paid(env, purpose), state: "not_in_order", missing: adapter.missing(env) });
    }
  }
  return statuses;
}

/** The adapters that run for a purpose, in order, without building anything. */
export function chainPlan(env: AiEnv, purpose: TextPurpose, adapters: readonly ProviderAdapter[] = BUILTIN_ADAPTERS): ProviderAdapter[] {
  const byId = new Map(adapters.map((adapter) => [adapter.id, adapter]));
  return providerStatuses(env, purpose, adapters)
    .filter((status) => status.state === "active")
    .map((status) => byId.get(status.id)!);
}

/** The prompt a manual check sends: one word back, a few tokens at most. */
export const CHECK_PROMPT = { system: "You are a connectivity check. Reply with the single word OK.", user: "Reply with OK." } as const;

export interface ProviderCheck {
  id: string;
  ok: boolean;
  /** Provider name that answered (for a chain check, the one that won). */
  provider?: string;
  errorClass?: string;
  ms: number;
  /** Every provider tried, for a chain check. */
  attempts?: Array<{ provider: string; ok: boolean; errorClass?: string }>;
}

/**
 * Sends CHECK_PROMPT through one adapter, whatever the chain order or
 * AI_ALLOW_PAID says: an operator asked for it, and it spends a few tokens.
 * Never throws; a missing variable answers `not_configured` without a call.
 */
export async function checkProvider(
  env: AiEnv,
  id: string,
  options: { purpose?: TextPurpose; fetch?: typeof fetch; timeoutMs?: number; adapters?: readonly ProviderAdapter[]; now?: () => number; record?: AiRecorder; reserve?: AiReserve; strictLimited?: boolean } = {}
): Promise<ProviderCheck> {
  const now = options.now ?? Date.now;
  const adapter = (options.adapters ?? BUILTIN_ADAPTERS).find((candidate) => candidate.id === id);
  if (!adapter) return { id, ok: false, errorClass: "unknown_provider", ms: 0 };
  if (adapter.missing(env).length) return { id, ok: false, errorClass: "not_configured", ms: 0 };
  const started = now();
  const purpose = options.purpose ?? "chat";
  try {
    // A strict limit on this provider is passed on, so the engine refuses it without a reserve port (ticket #152).
    const provider = { ...adapter.create({ env, purpose, fetch: options.fetch }), ...(options.strictLimited ? { strictLimit: true as const } : {}) };
    // One provider through the engine, so the run is reported exactly as a request is (runReport).
    const result = await createAiService({
      providers: [provider],
      timeoutMs: options.timeoutMs ?? 20_000,
      deadlineMs: options.timeoutMs ?? 20_000,
      logger: { warn: () => undefined },
      reserve: options.reserve,
    }).generate(CHECK_PROMPT, { maxTokens: 32 });
    options.record?.(runReport(purpose, CHECK_PROMPT, result));
    return result.ok
      ? { id, ok: true, provider: result.provider ?? provider.name, ms: now() - started }
      : { id, ok: false, provider: result.provider ?? provider.name, errorClass: result.errorClass, ms: now() - started };
  } catch {
    return { id, ok: false, errorClass: "transport", ms: now() - started };
  }
}

/**
 * Sends CHECK_PROMPT through a purpose's whole chain, the same way a real
 * request goes: the first provider that answers wins, and `attempts` shows
 * every provider that failed before it. A fresh health record, so a check
 * never cools down a provider for real traffic.
 */
export async function checkChain(
  env: AiEnv,
  purpose: TextPurpose,
  options: { fetch?: typeof fetch; deadlineMs?: number; adapters?: readonly ProviderAdapter[]; now?: () => number; providers?: AiProvider[]; record?: AiRecorder; reserve?: AiReserve } = {}
): Promise<ProviderCheck> {
  const now = options.now ?? Date.now;
  const id = `chain:${purpose}`;
  // A saved chain passes its own providers (ticket #139); otherwise the environment's.
  const providers = options.providers ?? realProviders(env, purpose, options.fetch, options.adapters);
  if (providers.length === 0) return { id, ok: false, errorClass: "no_provider", ms: 0, attempts: [] };
  const started = now();
  const result = await createAiService({
    providers,
    timeoutMs: 15_000,
    deadlineMs: options.deadlineMs ?? 40_000,
    logger: { warn: () => undefined },
    reserve: options.reserve,
  }).generate(CHECK_PROMPT, { maxTokens: 32 });
  options.record?.(runReport(purpose, CHECK_PROMPT, result));
  return {
    id,
    ok: result.ok,
    ...(result.provider ? { provider: result.provider } : {}),
    ...(result.ok ? {} : { errorClass: result.errorClass }),
    ms: now() - started,
    attempts: result.attempts.map(({ provider, ok, errorClass }) => ({ provider, ok, ...(errorClass ? { errorClass } : {}) })),
  };
}

/**
 * The provider chain for a purpose. Pass `adapters` to add your own (for
 * example `[...BUILTIN_ADAPTERS, myAdapter]`) and list its id in
 * AI_PROVIDER_ORDER, or rely on the default order (built-ins, then yours).
 */
export function realProviders(
  env: AiEnv,
  purpose: TextPurpose,
  fetchImpl?: typeof fetch,
  adapters: readonly ProviderAdapter[] = BUILTIN_ADAPTERS
): AiProvider[] {
  const explicit = configuredOrder(env, purpose) !== null;
  return chainPlan(env, purpose, adapters).map((adapter, index) => {
    const provider = adapter.create({ env, purpose, fetch: fetchImpl });
    const base = { name: provider.name, generate: provider.generate, stream: provider.stream, group: adapter.id, model: provider.model, effort: provider.effort };
    // Explicit order: the operator's sequence stands. Default: paid ones go last.
    return explicit ? { ...base, priority: index } : { ...base, lastResort: adapter.paid(env, purpose) || provider.lastResort };
  });
}

/** Every provider the chain could use for a purpose, in the operator's order (or the built-in one), each with its name and model when configured. */
// shortcut: "already answering" is read from facts only (environment keys, not a saved credential, and free or allowed by the environment's AI_ALLOW_PAID). A key added to the environment after release looks like an old one, so it also warns.
export function chainCandidates(
  env: AiEnv,
  purpose: TextPurpose,
  adapters: readonly ProviderAdapter[] = BUILTIN_ADAPTERS,
  savedCredentialIds: ReadonlySet<string> = new Set()
): ChainCandidate[] {
  const byId = new Map(adapters.map((adapter) => [adapter.id, adapter]));
  const ids = configuredOrder(env, purpose) ?? adapters.filter((adapter) => !adapter.defaultPurposes || adapter.defaultPurposes.includes(purpose)).map((adapter) => adapter.id);
  return ids.flatMap((id) => {
    const adapter = byId.get(id);
    if (!adapter) return [];
    const missing = adapter.missing(env);
    const provider = missing.length ? null : adapter.create({ env, purpose });
    const paid = adapter.paid(env, purpose);
    const answeringAtRelease = !savedCredentialIds.has(id) && (!paid || paidAllowed(env));
    return [{ id, paid, missing, name: provider?.name ?? null, model: provider?.model ?? null, training: trainingTerms(id).verdict, answeringAtRelease }];
  });
}

/**
 * What the saved configuration can choose from, for one purpose: every provider with its
 * models (built-in, cached live list, the environment's model), configuration, paid use
 * and training terms. Plain data, no network: the admin page and the server build the
 * same facts, so the preview and a request agree.
 */
export function chainFacts(
  env: AiEnv,
  purpose: TextPurpose,
  live: ReadonlyMap<string, readonly { id: string; label: string }[]> = new Map(),
  adapters: readonly ProviderAdapter[] = BUILTIN_ADAPTERS,
  savedCredentialIds: ReadonlySet<string> = new Set()
): ChainFacts {
  const allowed = paidAllowed(env);
  const providers: ProviderFact[] = adapters.map((adapter) => {
    const missing = adapter.missing(env);
    const known = new Map<string, { label: string; efforts: readonly Effort[] | null }>();
    for (const model of builtInModels(adapter.id)) known.set(model.id, { label: model.label, efforts: model.efforts });
    for (const model of live.get(adapter.id) ?? []) if (!known.has(model.id)) known.set(model.id, { label: model.label, efforts: null });
    const envModel = missing.length ? null : adapter.create({ env, purpose }).model;
    if (envModel && !known.has(envModel)) known.set(envModel, { label: envModel, efforts: null });
    const models = [...known].map(([id, info]) => {
      const paid = adapter.paidModel ? adapter.paidModel(env, id) : adapter.paid(env, purpose);
      return { id, label: info.label, efforts: info.efforts, known: true, paid, answeringAtRelease: !savedCredentialIds.has(adapter.id) && (!paid || allowed) };
    });
    return { id: adapter.id, label: adapter.label, missing, training: trainingTerms(adapter.id).verdict, models };
  });
  return { paidAllowed: allowed, providers };
}

/**
 * The chain for a saved configuration: entries in order, skipped ones with
 * their reason. Each provider carries its place as `priority`, so the engine
 * keeps this order and speed does not reorder it. A saved Main chain (config.chains.main)
 * is used in its own order; otherwise the Default chain.
 */
export function resolvedProviders(
  env: AiEnv,
  purpose: TextPurpose,
  config: AiConfig,
  fetchImpl?: typeof fetch,
  adapters: readonly ProviderAdapter[] = BUILTIN_ADAPTERS,
  savedCredentialIds: ReadonlySet<string> = new Set(),
  usage?: UsageInput,
  live?: ReadonlyMap<string, readonly { id: string; label: string }[]>
): { providers: AiProvider[]; entries: ChainEntry[]; skipped: ChainSkip[] } {
  const saved = chainFor(config.chains, purpose).items;
  const candidates = saved
    ? candidatesFromChain(chainFacts(env, purpose, live, adapters, savedCredentialIds), saved)
    : chainCandidates(env, purpose, adapters, savedCredentialIds);
  const { entries, skipped } = resolveChain({ candidates, config, paidAllowed: paidAllowed(env), purpose, usage });
  const byId = new Map(adapters.map((adapter) => [adapter.id, adapter]));
  const providers = entries.map((entry, index) => {
    const adapter = byId.get(entry.group)!;
    const provider = adapter.create({ env, purpose, fetch: fetchImpl, override: { model: entry.model ?? undefined, effort: entry.effort, paid: entry.paid } });
    return {
      // A saved entry is named provider/model; health and limits still key on the group.
      name: saved ? entry.name : provider.name,
      generate: provider.generate,
      stream: provider.stream,
      group: adapter.id,
      model: provider.model,
      effort: provider.effort,
      priority: index,
      // A saved chain's order is the order used, so nothing is a last resort. Otherwise a granted Claude placed first is not one; other paid entries are.
      lastResort: !saved && adapter.paid(env, purpose) && !entry.promoted,
      paid: saved ? entry.paid === true : adapter.paid(env, purpose),
      savedChain: true,
    };
  });
  return { providers, entries, skipped };
}

/** What one writer's model choice is checked against: the same facts and configuration the chain is resolved from. */
export interface ChoiceInput {
  env: AiEnv;
  purpose: TextPurpose;
  /** `{}` when nothing is saved and the environment decides. */
  config: AiConfig;
  adapters?: readonly ProviderAdapter[];
  savedCredentialIds?: ReadonlySet<string>;
  usage?: UsageInput;
  live?: ReadonlyMap<string, readonly { id: string; label: string }[]>;
}

/** One model a writer may put ahead of the chain. Names and ids only: safe to send to a page. */
export interface ModelChoice {
  provider: string;
  model: string;
  name: string;
}

export type ChoiceResult = { ok: true; name: string } | { ok: false; skip: ChainSkip };

/**
 * The one check behind the list and the recheck: `items` (every known model when
 * omitted) through resolveChain. Without a saved list, an explicit AI_PROVIDER_ORDER
 * is the whole set of providers that may run; others count as off.
 */
function resolveChoices(input: ChoiceInput, items?: readonly ChainItem[]) {
  const { env, purpose, config, usage } = input;
  const facts = chainFacts(env, purpose, input.live, input.adapters ?? BUILTIN_ADAPTERS, input.savedCredentialIds);
  const order = chainFor(config.chains, purpose).items ? null : configuredOrder(env, purpose);
  const wanted: readonly ChainItem[] = items ?? facts.providers.flatMap((provider) => provider.models.map((model) => ({ provider: provider.id, model: model.id })));
  const excluded: ChainSkip[] = [];
  const allowed = wanted.filter((item) => {
    if (!order || order.includes(item.provider)) return true;
    excluded.push({ provider: item.provider, model: item.model, reason: "off" });
    return false;
  });
  const resolved = resolveChain({ candidates: candidatesFromChain(facts, allowed), config, paidAllowed: paidAllowed(env), purpose, usage });
  return { facts, entries: resolved.entries, skipped: [...excluded, ...resolved.skipped] };
}

/** Every model the chain could use now: provider on, configured, allowed Paid use and inside its limits. */
export function choosableModels(input: ChoiceInput): ModelChoice[] {
  const { facts, entries } = resolveChoices(input);
  const names = new Map<string, string>(facts.providers.flatMap((provider) => provider.models.map((model) => [`${provider.id}/${model.id}`, `${model.label} (${provider.label})`] as const)));
  return entries.map((entry) => ({ provider: entry.group, model: entry.model!, name: names.get(entry.name) ?? entry.name }));
}

/**
 * The chain with a writer's chosen model first and no second copy of it. The choice
 * is checked again here; one that no longer passes leaves the chain untouched.
 */
export function withFirst<T extends { providers: AiProvider[]; entries: ChainEntry[] }>(
  input: ChoiceInput,
  chain: T,
  first: ChainItem,
  fetchImpl?: typeof fetch
): T & { choice: ChoiceResult } {
  const { entries, skipped } = resolveChoices(input, [first]);
  const entry = entries[0];
  if (!entry) return { ...chain, choice: { ok: false, skip: skipped[0]! } };
  const adapter = (input.adapters ?? BUILTIN_ADAPTERS).find((each) => each.id === entry.group)!;
  const built = adapter.create({ env: input.env, purpose: input.purpose, fetch: fetchImpl, override: { model: entry.model!, effort: entry.effort, paid: entry.paid } });
  const chosen: AiProvider = {
    name: entry.name,
    generate: built.generate,
    stream: built.stream,
    group: adapter.id,
    model: built.model,
    effort: built.effort,
    priority: 0,
    lastResort: false,
    paid: entry.paid === true,
    savedChain: true,
  };
  const rest = chain.entries.flatMap((each, index) => (chainKey(each) === chainKey(entry) ? [] : [{ entry: each, provider: chain.providers[index]! }]));
  return {
    ...chain,
    // Priorities keep the chain's order behind the choice, which an unmeasured speed ranking would not.
    providers: [chosen, ...rest.map((each, index) => ({ ...each.provider, priority: index + 1 }))],
    entries: [entry, ...rest.map((each) => each.entry)],
    choice: { ok: true, name: entry.name },
  };
}
