# @sahan-sac/ai-core

## 1.1.4

No changes in this release.

## 1.1.3

No changes in this release.

## 1.1.2

### Patch Changes

- b4e955f: Text with one character repeated many thousands of times no longer stalls the parsers. The regular expressions for HTML tags, chart tables, slugs, page paths, email addresses, mailboxes, bearer tokens and bucket listings took time that grew with the square of the length or worse; they now read the text once.

## 1.1.1

No changes in this release.

## 1.1.0

### Minor Changes

- 7f63d7d: Default limits just under each provider's free allowance, and Mistral as a paid provider.
  
  - **Cloudflare Workers AI** stops at 9,500 neurons a UTC day unless you save another value (up to the free 10,000). Strict limits take `dailyNeurons`, `effectiveStrict` returns the default, and `strictWindows` marks its window with `unit: "neurons"`. Count that window with `neuronsFor(model, { input, output })`, not with tokens. If your app keeps strict-limit counters, handle this window before you upgrade.
  - **Groq** (95 requests and 190,000 tokens a day for each model) and **OpenRouter** (47 requests a day over `:free` models) have a soft daily default in `checkLimits`. A saved daily limit replaces it for that measure. Read it with `defaultLimit(providerId)`.
  - **Mistral** is now a paid provider, because its Free mode no longer includes API use. It joins a chain only when paid use is allowed. Default models: `mistral-large-4-0` for blog, `mistral-small-latest` for chat.
  - A saved paid-use answer for **OpenRouter** now wins over `OPENROUTER_ALLOW_PAID_MODELS` in both directions. The variable applies only with no saved answer.
  - `ceilingUse` also returns `input` and `output`.

## 1.0.0

### Major Changes

- f98e081: First stable release. No code change is needed when you come from 0.9.0: every import path, function and type of 0.9.0 is still there and works the same.
  
  **To upgrade**
  
  - Install all three together, for example `pnpm add @sahan-sac/ai-core@^1 @sahan-sac/blog-kit@^1 @sahan-sac/chat-kit@^1`. A range such as `^0.9.0` does not pick up 1.0.0 by itself.
  - Keep the three on the same version. blog-kit and chat-kit 1.x need ai-core 1.x.
  
  **From now on**
  
  - Semantic versioning applies: an import path, function or type is removed or changed only in a new major version.
  - New functions, options and import paths arrive in minor versions.

## 0.9.0

### Minor Changes

- 480e7bd: chat-kit streams replies and answers from searchable Knowledge. Additive: existing calls keep working.
  
  - `chat-kit/stream`: `streamChat`, a reply sentence by sentence, each checked with everything before it.
  - `chat-kit/parts`, `chat-kit/retrieve`: split public text into parts, choose those that fit a question, and name the sources a reply used.
  - `chat-kit/attacks`: attack questions for your own models, judged by code.
  - `chat-kit/guard`: `filterReply`, and `privateText` for text a reply must not copy. More secret formats are caught.
  - `chat-kit/visitor-cookie`: signed reply ids, so only the visitor who got a reply can rate it.
  - `ai-core`: `stream()` on the provider chain, with one strict-limit reservation for each request.

## 0.8.0

### Minor Changes

- 02ad355: blog-kit writes long posts in steps, from Post sources a writer selects. Additive: existing calls keep working.
  
  - `blog-kit/outline`, `blog-kit/outline-ai`: an Outline of a post, planned by a model and edited before anything is written.
  - `blog-kit/sections`, `blog-kit/sections-ai`: write one section per request and place it in the post's body.
  - `blog-kit/sources`: public Post sources from approved fields only, with one function for the preview and the request.
  - `blog-kit/redact`: private Post sources with secrets and personal details removed, and a check for text that names them.
  - `blog-kit/tools`: rewrite, expand, shorten, correct or change the tone of selected text.
  - `blog-kit/suggestions`, `blog-kit/suggestion-html`: titles, internal links and image descriptions.
  - `blog-kit/checks`: a check before publishing that uses no AI.
  - `blog-kit/claims`: statements in a post that nothing supports, on request.
  - `generateBlogPost` accepts Post sources, and one model can be chosen for one post, with the chain as its fallback.

## 0.7.0

### Minor Changes

- f623ffc: Release 1 of the AI upgrade. `ai-core` adds package-visible exports and no removals:
  
  - New subpath exports: `config`, `chain`, `catalog`, `catalog-merge`, `live-models`, `policy`, `credentials`, `seal`, `limits`, `strict-limits` and `incidents`. `realProviders(env, purpose)` and the existing exports keep their behaviour.
  - Claude calls go through `@anthropic-ai/sdk` (pinned 1.23.0, SDK retries off). Effort, native JSON output and refusal handling apply to entries from the resolver.
  - A second Claude key, `ANTHROPIC_API_KEY_2` (chain entry `anthropic-2`), always calls `https://api.anthropic.com`. It joins the default order only when set. Claude subscription tokens (`sk-ant-oat...`) are refused for both keys.
  - Successful outcomes may carry `usage` and `servedModel`. Attempts carry model, effort and usage.
  - `aiEnvSchema` gains `ANTHROPIC_API_KEY_2` and `VOYAGE_API_KEY`. `ENABLE_BLOG_AI` and `ENABLE_CHATBOT` are marked deprecated; a saved admin switch replaces them.
  
  `blog-kit` and `chat-kit` accept an optional `reserve` dependency for strict limits. Callers that do not pass it are unchanged.

## 0.6.4

### Patch Changes

- e421667: `looksLikeLeak` recognizes current key formats: Anthropic, OpenAI project keys, OpenRouter, Groq, NVIDIA, xAI, Perplexity, GitHub fine-grained and app tokens, npm, Resend, Brevo, Stripe live, AWS and PEM private keys. Chat replies and generated posts that contain one are refused, also when JSON escapes hide it in the raw reply. Placeholders such as `gsk_your_groq_api_key_here` pass.

## 0.6.3

### Patch Changes

- 82448cb: Package metadata names the author and links to https://sahansachintha.vercel.app. No code changes.

## 0.6.2

No changes in this release.

## 0.6.1

### Patch Changes

- 865bb94: Released through npm Trusted Publishing, so each version carries a provenance statement naming the workflow that built it. No code change.

## 0.6.0

No changes in this release.

## 0.5.0

### Minor Changes

- c0127d5: OmniRoute provider. `omniroute` is a free adapter for a self-hosted OmniRoute gateway: one OpenAI-compatible endpoint that pools many providers' free tiers and fails over between them. It turns on with `OMNIROUTE_BASE_URL` (https, or http on localhost; `/v1` is added when missing; credentials in the URL are refused), sends `OMNIROUTE_API_KEY` when set, and defaults to the gateway's `auto/best-free` model (`OMNIROUTE_MODEL`, `BLOG_OMNIROUTE_MODEL` and `CHAT_OMNIROUTE_MODEL` override it). It is first in the default order, so it leads the chat and blog chains whenever it is configured, and it never needs `AI_ALLOW_PAID`.
  
  Free only, even with `AI_ALLOW_PAID`: a model override that is not a free route (`isFreeRoute`: ends `-free` or `:free`) is replaced by `auto/best-free`. `OMNIROUTE_ALLOW_PAID` lets an override name a paid route, but only together with `AI_ALLOW_PAID`; the gateway then counts as paid for that purpose and runs as a last resort. `ProviderAdapter.paid` takes an optional `purpose`, so an adapter can be paid for one purpose and free for the other.

## 0.4.0

### Minor Changes

- 396e692: Three more free-tier adapters:
  - `groq`: Groq free plan, keyed by `GROQ_API_KEY`. Default models `openai/gpt-oss-120b` for the blog and `openai/gpt-oss-20b` for chat.
  - `mistral`: Mistral free Experiment plan, keyed by `MISTRAL_API_KEY`. This plan may train on prompts, so the adapter runs in the blog chain only unless `AI_PROVIDER_ORDER_CHAT` lists it.
  - `cloudflare`: Cloudflare Workers AI, with 10,000 free neurons a day. Needs `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_AI_API_TOKEN`.
  
  None of them is paid, so none needs `AI_ALLOW_PAID`. Each model can be overridden per purpose. Adapters gain an optional `defaultPurposes`.

### Patch Changes

- 1570cf6: A provider that answers 402 (no credits, or an empty prepaid wallet) now cools down for 30 minutes instead of being retried on every request, so an unfunded account costs one probe per window rather than a failed round trip each time. `cooldownFor` is exported.

## 0.3.1

### Patch Changes

- 5e7f3cb: The build shares modules between subpaths (code splitting) instead of copying them into each one. Before, a class imported from two subpaths was two different classes, so `instanceof` failed (for example `EmailGuardError` from `@sahan-sac/email-kit/guards` against an error thrown through `./layout`), and module-level state such as caches existed once per subpath.

## 0.3.0

### Minor Changes

- b9d2dd6: `createAiService().generate()` takes an optional `signal`. Aborting it stops the chain at once: running attempts are aborted, no further provider starts, and the result is `errorClass: "aborted"`. Aborted attempts are not logged and do not put a provider into cooldown.
- 4fa21e3: Provider registry and more providers. New `@sahan-sac/ai-core/adapters`: each provider is an adapter with its own env guard and paid flag (`BUILTIN_ADAPTERS`), and `realProviders` builds the chain from it. Added OpenAI, Anthropic (Messages API over REST), DeepSeek, xAI, Perplexity and one custom OpenAI-compatible endpoint (`AI_CUSTOM_*`), all paid and gated by `AI_ALLOW_PAID` (the custom one unless `AI_CUSTOM_FREE`). `AI_PROVIDER_ORDER`, `AI_PROVIDER_ORDER_BLOG` and `AI_PROVIDER_ORDER_CHAT` choose which providers run and in what order; an explicit order is kept as given (`AiProvider.priority`), while cooling providers still drop behind healthy ones. `providerStatuses` explains each adapter's place for health screens, `textAiConfigured(env, purpose?)` checks one purpose's chain, and apps can pass their own adapters to `realProviders`. New factories `openAiCompatibleProvider` and `anthropicProvider`. Existing variables and `realProviders(env, purpose, fetch?)` work as before.
- f465908: Owner guidance and on-demand checks. `@sahan-sac/ai-core/guard` adds `guidanceSection(text)`, which appends the site owner's standing guidance after a prompt's fixed rules (it steers, never overrides them, and never changes how fenced data is treated), `mergeGuidance(...parts)` to join global and per-feature guidance, and an optional `maxLength` on `wrapUserData`. `@sahan-sac/ai-core/adapters` adds `checkProvider(env, id)` and `checkChain(env, purpose)`: each sends a one-line prompt (a few tokens) through one adapter or a whole chain and reports who answered, how long it took and every fall-through, for a health screen's manual Check button. Neither runs on its own, and neither cools a provider down for real traffic.

## 0.2.0

No changes in this release.

## 0.1.0

### Minor Changes

- b620f44: First release. ai-core: the free-by-default provider chain (Gemini, OpenRouter, NVIDIA, then paid Vertex) with hedging, cooldowns and deadlines, env-driven model resolution, image generation, prompt guards and the shared env schema (ENABLE_BLOG_AI, ENABLE_CHATBOT). blog-kit: full-post, SEO, draft and cover generation, AI images through an ImageSink port, and pure blog utilities. chat-kit: runChat, guarded prompts, output filtering, the knowledge builder, the ChatStore contract and the visitor rate-limit cookie. Licensed Apache-2.0.
