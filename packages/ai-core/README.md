# @sahan-sac/ai-core

The AI layer shared by `@sahan-sac/blog-kit` and `@sahan-sac/chat-kit`: a free-by-default provider chain with automatic fallback, a provider registry you can configure and extend from the environment, model resolution, image generation (NVIDIA FLUX, then paid Gemini/Vertex), and prompt-injection guards.

Headless and framework-agnostic: no Prisma, no Next.js APIs, no React. Everything takes a parsed env or config object; only `aiEnvFromProcess()` reads `process.env`.

## How a request is answered

Two patterns, kept separate:

- **Adapters.** Every provider is wrapped as an `AiProvider` with one `generate(prompt, options)` that returns `{ ok: true, text }` or a classified failure (`http_429`, `timeout`, `truncated`, `invalid_output`, ...). It never throws. Built in: Gemini, OpenRouter (two keys), NVIDIA, OpenAI, Anthropic (Claude), DeepSeek, xAI (Grok), Perplexity, one custom OpenAI-compatible endpoint (vLLM, Ollama, LiteLLM, a gateway), and Vertex AI.
- **Chain of responsibility.** `createAiService({ providers })` hands the prompt to the first provider. On any retryable failure it passes the prompt to the next one, until one answers, a non-retryable failure stops it, the deadline passes, or the caller aborts. On top of that:
  - a provider that timed out or was rate limited cools down and moves behind the healthy ones;
  - optional hedging starts the next provider while a slow one is still running, and the first valid answer wins;
  - an `accept` check turns a malformed reply into a failure, so the chain moves on.

The registry (`@sahan-sac/ai-core/adapters`) decides which adapters form a chain and in what order:

1. `AI_PROVIDER_ORDER_BLOG` or `AI_PROVIDER_ORDER_CHAT` for that purpose, else `AI_PROVIDER_ORDER`, else the default order: `gemini, openrouter, openrouter-2, nvidia, openai, anthropic, anthropic-2, deepseek, xai, perplexity, custom, vertex`.
2. An adapter runs only when its variables are set. A paid adapter also needs `AI_ALLOW_PAID=true`, even when it is listed.
3. **Explicit order:** only the listed ids run, in that order. Speed never reorders them; cooling still does.
4. **Default order:** paid adapters are last resorts, and the free ones are reordered by observed speed.

## Subpaths

| Import | What |
| --- | --- |
| `@sahan-sac/ai-core/env` | `aiEnvSchema` (zod), `parseAiEnv(source)`, `aiEnvFromProcess()`, `AiEnv` |
| `@sahan-sac/ai-core/adapters` | `BUILTIN_ADAPTERS`, `ProviderAdapter`, `realProviders(env, purpose, fetch?, adapters?)`, `chainPlan`, `providerStatuses` (why each adapter is in or out, for health screens), `checkProvider` / `checkChain` (manual checks), `configuredOrder`, `PAID_TEXT_MODELS` |
| `@sahan-sac/ai-core/providers` | `createAiService` (the chain), `sharedAiHealth`, `realProviders` (re-exported), the provider factories: `geminiProvider`, `openRouterProvider`, `nvidiaProvider`, `openAiCompatibleProvider`, `anthropicProvider`, `vertexProvider` |
| `@sahan-sac/ai-core/availability` | `textAiConfigured(env, purpose?)`, `blogAiEnabled`, `blogAiImagesEnabled`, `chatbotEnabled` |
| `@sahan-sac/ai-core/models` | `textModels`, `imageModels`, verified free defaults, `paidAllowed`, `vertexConfigured` |
| `@sahan-sac/ai-core/image` | `imageConfigFromEnv`, `generateImage` |
| `@sahan-sac/ai-core/vertex` | `getVertexAccessToken` (service-account JWT exchange, cached) |
| `@sahan-sac/ai-core/guard` | `wrapUserData(text, maxLength?)`, `guidanceSection`, `mergeGuidance`, `looksLikeLeak`, `ModelPrompt` |
| `@sahan-sac/ai-core/log` | `AiLogger`, `consoleAiLogger` |
| `@sahan-sac/ai-core/config` | `aiConfigSchema` (zod) for the saved configuration, `changedPrices`, `providerOn`, `offUntilAllowed`, `SkipReason` |
| `@sahan-sac/ai-core/chain` | Chain rules: `chainItemSchema`, `mainChainSchema`, `CHAIN_MAX`, `checkChainItems`, `chainFor` (custom, Main or Default for a Purpose), `candidatesFromChain` |
| `@sahan-sac/ai-core/catalog` | `builtInModels(providerId)`, `resolvePrice`, `isSafeModelId`, `ModelPrice` |
| `@sahan-sac/ai-core/catalog-merge` | `mergeModels`: built-in and live model lists merged, with status per model |
| `@sahan-sac/ai-core/live-models` | `fetchLiveList`, `parseLiveList`, `LIVE_LIST_ENDPOINTS`, `LIVE_LIST_LIMITS` |
| `@sahan-sac/ai-core/policy` | Prompt-training rules: `TRAINING_TERMS`, `trainingTerms`, `trainingGate` (`ok`, `warning`, `blocked`), `paidFor` |
| `@sahan-sac/ai-core/credentials` | Saved credential sets: `CREDENTIAL_SPECS`, `credentialFieldsOf`, `applySavedSet` (the set replaces the environment's, never mixed), `checkCredential` (free key check) |
| `@sahan-sac/ai-core/seal` | Sealing of saved sets: `sealSecretSet`, `openSecretSetWithKeys`, `credentialKeys`, `credentialKeyProblem` (AES-256-GCM, key derived with HKDF, provider id as additional data) |
| `@sahan-sac/ai-core/limits` | Usage limits: `limitsSchema`, `limitSetSchema`, `defaultLimit`, `METRICS`, `PERIODS`, `LimitHit` |
| `@sahan-sac/ai-core/strict-limits` | Strict limits: `strictLimitsSchema`, `effectiveStrict`, `strictWindows`, `checkStrictSave`, `VOYAGE_FREE_TOKENS`, `VOYAGE_DEFAULT_TOTAL_TOKENS`, `CLOUDFLARE_FREE_NEURONS`, `CLOUDFLARE_DEFAULT_DAILY_NEURONS`, `neuronsFor` |
| `@sahan-sac/ai-core/incidents` | Provider incident rules: `countsAsFailure`, `nextHealth`, `applyOutcome`, `purposeDown`, `INCIDENT_AFTER` (3) |

`providers`, `adapters`, `image` and `vertex` reach `server-only` code: use them from server code only.

## Environment

`ENABLE_BLOG_AI` and `ENABLE_CHATBOT` are deprecated (marked in `src/env.ts`). The packages still read them, and `chatbotSwitchOn` / `blogSwitchOn` (`src/availability.ts`) give the answer: a saved switch wins, and nothing saved keeps the old combination.

Spread the schema into your own env module so the names never drift:

```ts
import { aiEnvSchema } from "@sahan-sac/ai-core/env";

const schema = z.object({ ...aiEnvSchema.shape, DATABASE_URL: z.string() });
```

| Variable | Default | Meaning |
| --- | --- | --- |
| `ENABLE_BLOG_AI` | `false` | **Deprecated.** Read only until the blog AI switch is saved in the admin (Blog writer). After that the saved switch decides, and this variable does nothing. Blog AI also needs a blog text provider |
| `ENABLE_CHATBOT` | `true` | **Deprecated.** Read only until the chatbot switch is saved in the admin (Chatbot settings). After that the saved switch decides. `false`/`0`/`no`/`off` turns it off. The chatbot also needs a chat text provider |
| `AI_ALLOW_PAID` | `false` | Lets paid providers join the chains: OpenAI, Anthropic, Mistral, DeepSeek, xAI, Perplexity, the custom endpoint (unless `AI_CUSTOM_FREE`), Vertex text and images, Gemini images |
| `AI_PROVIDER_ORDER`, `AI_PROVIDER_ORDER_BLOG`, `AI_PROVIDER_ORDER_CHAT` | built-in order | Comma-separated adapter ids; only the listed ones run, in that order |
| `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `OPENROUTER_API_KEY_2`, `NVIDIA_API_KEY` | unset | Free text providers; `NVIDIA_API_KEY` is also the free image provider |
| `OPENROUTER_BASE_URL`, `OPENROUTER_ALLOW_PAID_MODELS` | OpenRouter API, `false` | OpenRouter settings |
| `OPENAI_API_KEY`, `OPENAI_BASE_URL` | unset, OpenAI API | OpenAI (paid); the base URL also points it at any OpenAI-compatible gateway |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_BASE_URL` | unset, Anthropic API | Anthropic Messages API through `@anthropic-ai/sdk` (paid); `ANTHROPIC_BASE_URL` applies to this key only |
| `ANTHROPIC_API_KEY_2` | unset | Second Claude key, chain entry `anthropic-2` (paid). Always `https://api.anthropic.com`, never `ANTHROPIC_BASE_URL`. Subscription tokens (`sk-ant-oat…`) are refused for both keys |
| `OMNIROUTE_BASE_URL`, `OMNIROUTE_API_KEY` | unset | Your self-hosted [OmniRoute](https://github.com/diegosouzapw/OmniRoute) gateway (https, or http on localhost; `/v1` added when missing) and its gateway key. Free only and first in the default order when set. Model `auto/best-free`; override with `OMNIROUTE_MODEL` or `BLOG_`/`CHAT_` variants. An override must be a free route (ends `-free` or `:free`), or the free default replaces it |
| `OMNIROUTE_ALLOW_PAID` | `false` | Lets an OmniRoute override name a paid route. `AI_ALLOW_PAID` alone never does; both must be on, and the paid route then runs as a last resort |
| `GROQ_API_KEY` | unset | Groq free plan (no card). Models `openai/gpt-oss-120b` (blog) and `openai/gpt-oss-20b` (chat); override with `GROQ_MODEL` or `BLOG_`/`CHAT_` variants |
| `MISTRAL_API_KEY` | unset | Mistral (paid: its Free mode has no API use), which may train on prompts unless you opt out. Models `mistral-large-4-0` (blog) and `mistral-small-latest` (chat). Blog chain only, unless `AI_PROVIDER_ORDER_CHAT` lists `mistral` |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_AI_API_TOKEN` | unset | Cloudflare Workers AI, 10,000 free neurons a day; stops at 9,500 a day unless a lower or higher limit (up to 10,000) is saved. Models `@cf/openai/gpt-oss-120b` / `-20b`; override with `CLOUDFLARE_AI_MODEL` |
| `DEEPSEEK_API_KEY`, `XAI_API_KEY`, `PERPLEXITY_API_KEY` | unset | Paid OpenAI-compatible providers |
| `AI_CUSTOM_BASE_URL`, `AI_CUSTOM_MODEL`, `AI_CUSTOM_API_KEY`, `AI_CUSTOM_NAME`, `AI_CUSTOM_FREE` | unset, `false` | One custom OpenAI-compatible endpoint. The key is optional for a local server. Paid unless `AI_CUSTOM_FREE=true` |
| `GOOGLE_CLIENT_EMAIL`, `GOOGLE_PRIVATE_KEY`, `GOOGLE_CLOUD_PROJECT` | unset | Vertex service account (paid). Keep the key on one line with literal `\n` |
| `GOOGLE_TOKEN_URI` | Google's token endpoint | Override only for testing |
| `VOYAGE_API_KEY` | unset | Voyage search embeddings. Stored and checked only in release 1, and never a chain entry; it starts blocked until a developer allows it in the admin panel |
| `BLOG_<P>_MODEL`, `CHAT_<P>_MODEL`, `<P>_MODEL` | built-in defaults | Model per provider `<P>` (`GEMINI`, `OPENROUTER`, `NVIDIA`, `VERTEX`, `OPENAI`, `ANTHROPIC`, `DEEPSEEK`, `XAI`, `PERPLEXITY`): purpose variable, then provider-wide, then default. Paid-provider names change often, so set them |
| `IMAGE_*_MODEL`, `IMAGEN_MODEL` | verified free defaults | Image models |

## Example

```ts
import { chatbotEnabled } from "@sahan-sac/ai-core/availability";
import { aiEnvFromProcess } from "@sahan-sac/ai-core/env";
import { createAiService, realProviders, sharedAiHealth } from "@sahan-sac/ai-core/providers";

const env = aiEnvFromProcess();
if (chatbotEnabled(env)) {
  const ai = createAiService({ providers: realProviders(env, "chat"), health: sharedAiHealth, timeoutMs: 12_000, deadlineMs: 20_000 });
  const result = await ai.generate({ system: "You are helpful.", user: "Hello" }, { maxTokens: 200, signal: request.signal });
  // result.provider: who answered; result.attempts: every provider tried, with its error class.
}
```

Pass the request's `signal` so a client that disconnects stops the chain: every running attempt is aborted, no further provider starts, and the result is `{ ok: false, errorClass: "aborted" }`. An aborted attempt is not logged or cooled down.

## Your own adapter

```ts
import { BUILTIN_ADAPTERS, realProviders, type ProviderAdapter } from "@sahan-sac/ai-core/adapters";
import { openAiCompatibleProvider } from "@sahan-sac/ai-core/providers";

const groq: ProviderAdapter = {
  id: "groq",
  label: "Groq",
  paid: () => false,
  missing: () => (process.env.GROQ_API_KEY ? [] : ["GROQ_API_KEY"]),
  create: ({ fetch }) =>
    openAiCompatibleProvider({ name: "groq", apiKey: process.env.GROQ_API_KEY!, baseUrl: "https://api.groq.com/openai/v1", model: "llama-3.3-70b-versatile", fetch }),
};

const providers = realProviders(env, "chat", undefined, [...BUILTIN_ADAPTERS, groq]);
// Default order: the built-ins, then groq. Or list it: AI_PROVIDER_ORDER=groq,gemini
```

For a settings screen, `providerStatuses(env, purpose)` reports each adapter's state: `active` (with its position), `not_configured` (with the missing variable names, never values), `needs_paid`, `not_in_order` or `unknown`.

## Manual checks

Reachability for an AI provider means a real prompt, which spends tokens, so run it only when an operator asks:

```ts
import { checkChain, checkProvider } from "@sahan-sac/ai-core/adapters";

await checkProvider(env, "anthropic"); // { id, ok, provider, ms } or { ok: false, errorClass: "http_401", ... }
await checkChain(env, "blog"); // the whole chain once: who answered, and `attempts` for every fall-through
```

`checkProvider` ignores the order and `AI_ALLOW_PAID` (the operator asked for that provider) and answers `not_configured` without a call when a variable is missing. `checkChain` uses a fresh health record, so a failed check never cools a provider down for real traffic.

## Owner guidance

`guidanceSection(text)` appends the site owner's standing guidance (voice, facts, do and don't) after a prompt's fixed rules; it returns `""` for empty text and caps the length. `mergeGuidance(global, perFeature)` joins the layers. Guidance steers the model but never overrides the rules above it or how fenced data is treated.
