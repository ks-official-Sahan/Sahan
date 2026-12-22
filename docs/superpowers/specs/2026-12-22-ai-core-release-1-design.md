# AI upgrade, release 1: ai-core and the AI admin section

Status: approved by the owner on 2026-12-22. Nothing in it is built yet.
Branch: `feat/ai-core-1`. Portfolio version on release: 2.1.0.
Terms: `packages/ai-core/GLOSSARY.md`.

Items marked **(my call)** were proposed by the author and approved with this document.

## 1. Intent

Today the site's AI is set up only through environment variables: which providers run, in what order, with which models, and whether paid ones may be used. A change needs access to Vercel and a redeploy, nobody can see what is used or what it costs, and Claude is a small, dated integration.

After this release, the AI setup is managed in the admin panel by the people allowed to, credentials can be kept there encrypted, Claude is a full provider, and every request is counted. Releases 2 (blog) and 3 (chatbot) build on it.

### Goals

1. Claude through the official SDK, with effort, structured output and correct handling of refusals.
2. Chains with ordered providers, ordered models inside each provider, and an effort per model, set from the admin panel.
3. Developer-only credentials, encrypted in the database, behind an MFA check.
4. Usage limits per provider and per model, with usage and cost analytics.
5. Provider monitoring, change history and restore.
6. Nothing changes for visitors or writers on the day it is deployed.

### Non-goals

- Blog features (release 2) and chatbot features (release 3). Their pages appear in the menu when they have something to show, not as empty placeholders.
- Streaming replies. The engine is not changed for it until release 3.
- Choosing the order of image providers in the admin panel. Images obey credentials, switches, paid use and limits, but keep their built-in order **(my call)**.
- Publishing to npm. The packages publish once, as 1.0.0, after release 3.

### Anti-goals

- A credential, or part of one longer than its last 4 characters, reaching a page, log, audit row, snapshot, cache or email. The one exception is a Reveal.
- A person thinking a limit protects them when it doesn't, for example a cost limit on a model whose price is unknown.
- A save in the admin panel that quietly starts spending money.

## 2. Constraints

- Every rule in `AGENTS.md` and `docs/ai/CONSTRAINTS.md`, in particular: gate first, audit in the same transaction, secrets as parameters, `notFound()` and never 403.
- Vercel Hobby: 60 s per function. 8 of 10 QStash schedules are in use, and the last two are reserved for releases 2 and 3.
- Logic lives in the packages, without a database, Redis or Next.js. The app supplies storage, permissions and screens.
- Package changes are additive. `realProviders(env, purpose)` and every other current export behave exactly as today, including order and default models, so an npm user who upgrades sees no change in cost.
- One new dependency: `@anthropic-ai/sdk` (approved).

## 3. Approaches

**A. Keep the engine, put a resolver in front of it (chosen).** A pure function turns "configuration + credentials + usage + health" into the ordered list of `AiProvider` objects that `createAiService()` already runs. Hedging, cooldowns, deadlines and output checks stay, with the small additions in 4.2. The same function's result feeds the admin screens, so what a screen shows is what a request does.

**B. Move to the Vercel AI SDK's provider registry and gateway.** Less code of our own for each provider, but we would lose hedging and the output check that stops broken JSON from winning, and gain a dependency per provider. Not approved, and riskier.

**C. A separate AI service or gateway (OmniRoute, LiteLLM) that holds keys, limits and logs.** Strong limits and analytics for free, but another server to host, secure and pay for, and the admin panel would only be a remote control. OmniRoute stays available as one provider.

A was settled in the interview: logic in the packages, storage in the site.

## 4. How a request is served

```
route (gate, rate limit, input checks)
  -> loadAiRuntime(purpose)          app: config, sealed credentials, usage, health
  -> resolveChain(...)               ai-core, pure: ordered entries + skipped ones with reasons
  -> createAiService({ providers })  ai-core, today's engine
  -> after(() => recordAttempts())   app: log rows, daily totals, provider state
```

### 4.1 Resolver

`@sahan-sac/ai-core/config` exports `aiConfigSchema` (zod) and `resolveChain({ purpose, env, config, usage, state })`. It returns:

- `entries`: one per provider and model, in order, ready to run. Entry names look like `anthropic/claude-opus-5-6`, and each has a `group` (the provider id).
- `skipped`: provider, model and one reason: `off`, `not_configured`, `needs_paid_use`, `trains_on_prompts`, `limit_reached`, `unknown_model`.

Order of decisions for a purpose:

1. A custom chain for that purpose, if saved.
2. The Main chain, if the purpose is set to follow it, or if nothing is chosen for the purpose and a Main chain is saved.
3. Otherwise the Default chain for that purpose.

**Before anything is saved** (the configuration was read and there is none), the app calls today's `realProviders(env, purpose)` unchanged. This is what keeps deploy day free of surprises.

**Once a configuration is saved**, the order shown is the order used: speed no longer reorders it. A provider that has just failed still drops behind the healthy ones for its cooldown. The first save shows the resulting order for each purpose before it is confirmed.

Default chain with a saved configuration: configured providers in the built-in order, paid ones last, except Claude once a developer has granted it paid use in the admin panel:

| Purpose | Claude's place | Model | Effort |
| --- | --- | --- | --- |
| Blog, and the SEO and writing helpers | First | `claude-opus-5-6` | medium |
| Chat | After the free providers | `claude-haiku-5-5` | low |

These models and places apply only when paid use was granted in the admin panel. A Claude that is paid only through `AI_ALLOW_PAID` keeps today's models and its last place.

SEO and writing helpers follow the blog chain and are logged under their own purpose, `seo`.

### 4.2 Engine changes

- `AiProvider` gains optional `group`, `model` and `effort`. A 401, 402 or 403 skips the group's remaining entries in that request and cools the whole group. A 429 or 404 cools only that model.
- A successful `AiOutcome` gains optional `usage` (input and output tokens) and `servedModel`. `AiAttempt` carries model, effort and usage.
- An attempt stopped because another one won is recorded as `cancelled`. Its tokens are estimated from the prompt length and marked as an estimate, because the provider may still bill it.
- Hedging never starts a paid entry while a free one is still running **(my call)**.

### 4.3 Claude

- `@anthropic-ai/sdk` replaces the plain REST adapter. SDK retries are off, because the chain retries. The approval is recorded in `docs/ai/DEPENDENCIES.md` when it is installed.
- There is one Claude path. Called without an effort, as `realProviders` does, it sends the same model, `max_tokens` and prompt as today. Effort, headroom, native JSON output and refusal fallback apply only to entries that come from the resolver **(my call)**.
- Effort goes in `output_config.effort`. No temperature, thinking budget, prefill or forced tool choice is sent.
- Thinking counts toward `max_tokens`, so the adapter adds headroom to the caller's figure by effort (low 1,000, medium 4,000, high 12,000, xhigh 24,000, max 32,000). Without it, chat's cap of 500 could be spent before a word is written. The builder checks these figures against live replies.
- JSON requests use `output_config.format`. The blog's schema is in Gemini's dialect (`OBJECT`, `propertyOrdering`), so the adapter converts it to JSON Schema and closes each object.
- Stop reasons `refusal`, `max_tokens` and `schema_enforcement_failed` become classified failures, and the chain moves on.
- Server-side refusal fallback (`fallbacks: "default"`) is on for Opus and Sonnet. Cost is counted for the model that answered.
- Claude Opus 5.6 needs 30-day data retention at Anthropic. The Providers page says so.
- Two Claude API keys can be used, decided by the owner on 2026-12-22: `ANTHROPIC_API_KEY` and `ANTHROPIC_API_KEY_2`. Each is its own provider entry with its own credential, switch, limits, usage and place in each chain (#151). Keys of one Claude organization share its rate limits, and the page says so.
- Claude subscription tokens (`CLAUDE_CODE_OAUTH_TOKEN`, values starting with `sk-ant-oat`) are refused and never sent. Anthropic tells developers of products to use API keys and forbids routing users' requests through subscription credentials ([legal and compliance](https://code.claude.com/docs/en/legal-and-compliance)).

### 4.4 Effort on other providers

The model catalogue says which efforts each model accepts. The adapter translates: `reasoning_effort` for OpenAI-compatible reasoning models, thinking level or budget for Gemini. A model that accepts none shows no effort control. An effort a model rejects is dropped, never sent.

### 4.5 Models and prices

`@sahan-sac/ai-core/catalog` holds a built-in list of known models with label, efforts, price per million tokens and the date the price was checked. `listModels()` on each adapter asks the provider for its live list. The site stores the last live list and merges the two: a live model we don't know is selectable with its price unknown, and a known model missing from the live list is marked "not offered now". Providers with no list endpoint use the built-in list.

Free providers have price 0. Developers can edit a price per model, and an edited price wins.

## 5. Credentials

### 5.1 Shape

Each adapter declares its fields: environment name, label, whether it is secret, whether it is required. A saved credential is the provider's whole set of fields. It replaces the environment's set completely and the two are never mixed, so a saved key can never be sent to an address that came from somewhere else.

`applyCredentials(env, saved)` returns an environment with those fields swapped in. Text adapters, image generation and checks all take that environment, so none of them needs to know where a key came from.

Saved addresses (custom endpoint, OmniRoute, base URLs) must be `https` and resolve to a public host, using the check in `lib/monitoring/ssrf.ts`. The app runs it on save and again before use, remembering a pass for a few minutes. ai-core itself does no address lookup. Addresses from the environment keep today's rules.

### 5.2 Encryption

- AES-256-GCM. The key is derived with HKDF from `AI_CREDENTIALS_KEY` (at least 32 characters). The provider id is bound in as additional data, so a value copied to another provider's row does not open.
- `AI_CREDENTIALS_KEY_PREVIOUS` is optional and is tried second. The Providers page then offers "Re-encrypt", which reseals every row, after which the old key can be removed.
- Without `AI_CREDENTIALS_KEY`, or with a short one, environment keys still work and saving is off with the reason shown. It does not stop the site from starting.
- A saved credential that can't be opened: the environment's is used if there is one, and Providers and Overview show an error **(my call)**.
- Only the sealed value is ever cached. It is opened in memory for each request.

A dedicated key is used because `docs/ai/ENV.template.md` tells operators they may rotate `INTERNAL_SIGNING_SECRET` at any time, which would destroy every stored credential. This gets an ADR.

### 5.3 Using them in the admin panel

Changed by the owner on 2026-12-22: super admins may now write credentials, but never read them.

| | Developer | Super admin |
| --- | --- | --- |
| See that a provider is configured, and from where | Yes | Yes |
| Last 4 characters, Reveal, Copy | Yes | No, not even while editing |
| Add, replace, remove a saved credential | Yes | Yes |
| Change one field and keep the others | Yes | No: always enters the whole set |

- The server enforces the last row. If a super admin could change only an address (a base URL or `GOOGLE_TOKEN_URI`), the hidden key would be sent to that address and could be read there. A super admin's save therefore never reuses a stored value, and the form starts empty. For a developer, changing an address field also asks for the secret fields again.
- The page and the actions never send a super admin a hint, a value or a value's length. A super admin's failed save returns no stored value either.
- Removing means the saved credential. A key in the environment can only be removed in the hosting account; switching the provider off stops its use at once.
- A credential never grants paid use. That stays with developers.
- This covers every provider, including Claude (`ANTHROPIC_API_KEY`), Voyage (`VOYAGE_API_KEY`) and Google Vertex (`GOOGLE_CLIENT_EMAIL`, `GOOGLE_PRIVATE_KEY`, `GOOGLE_CLOUD_PROJECT`, and optional `GOOGLE_TOKEN_URI`). The private key field takes several lines and accepts `\n` written as text, like the environment does.
- For developers, fields show the last 4 characters. The page never contains the value; Reveal is a Server Action that returns one field, and it hides again after 30 seconds. Copy works without showing it, and counts as a reveal.
- Every reveal, save and delete is audited with the provider and field name, never the value.
- Save asks for confirmation and first runs the free key check (the provider's models list or key endpoint, never a prompt), showing the result. A failed check can still be saved after a second confirmation, since a provider may simply be down.
- Delete asks for the provider's name to be typed and says what happens next: the environment's credential takes over, or the provider stops.

### 5.4 Voyage (optional)

- `VOYAGE_API_KEY` is optional. Without it nothing changes and nothing is reported as broken.
- Voyage has no text model. It makes embeddings and ranks search results, so it is never an entry in a chain and never answers a prompt. The Providers page lists it under "Search", with its credential and its on/off switch.
- Release 1 stores and checks the credential, and adds its strict limit (section 9). Release 3 is the first to use it (#171, #172): once a developer has allowed it, Voyage is the first choice for finding the Knowledge parts that fit a question. If the key is missing, switched off, not allowed, over its limit or failing, Postgres text search answers in the same request.
- Only public Knowledge and the visitor's question, after the secret filter, may be sent to it.
- By default Voyage may train on what it receives, and opting out needs a payment method on the account. It therefore starts blocked, like other providers in section 11, until a developer allows it.

## 6. MFA window

- One successful check unlocks sensitive AI actions for 30 minutes **in that session**, stored as `stepUpAt` on the `user_sessions` row. Signing out or revoking the session ends it. The page shows the time left and a "Lock now" button.
- Methods: authenticator app or passkey. Emailed codes and recovery codes are not accepted here **(my call)**: both roles must already have a strong factor (someone without one is sent to Account security to add it), and a mailbox should not be enough to read API keys.
- Passkeys can only sign in today: `verifyAuthentication` in `packages/auth-kit/src/webauthn/index.ts` fixes the purpose. auth-kit gains a step-up version using the existing `STEP_UP` purpose, so no enum changes. It requires user verification (fingerprint, face or PIN) **(my call)**. A challenge made for one purpose is never accepted for another. `packages/auth-kit/src/cache/ratelimit.ts` is not touched.
- The server decides. An action without a valid window answers "verification needed", the page opens the dialog, and then sends the same request again. Actions also re-check the permission.
- `requireStepUp(user)` is generic, so other parts of the admin panel can use it later. Backups and masking keep their emailed code and signed ticket, unchanged.

| Action | Permission | MFA window | Confirmation |
| --- | --- | --- | --- |
| Reveal or copy a credential | `manageAiProviders` | Yes | Yes |
| Save a credential (whole set) | `manageAi` | Yes | Yes |
| Delete a credential | `manageAi` | Yes | Typed |
| Paid use, provider limits, prices, prompt-training permission | `manageAiProviders` | Yes | Yes |
| Main chain, chatbot's chain | `manageAi` | Yes | Yes |
| Provider on or off | `manageAi` | Yes | Yes |
| Restore a snapshot or the defaults | `manageAi` | Yes | Typed |
| Blog chain, model limits | `manageAi` | No | Yes |
| Live test | `manageAi` | No | Only for a paid provider |
| Chatbot on or off | `manageChatbotTraining` | No | Yes |

The rules are the same for developers and super admins, except for credentials (section 5.3).

- The live test sends one short prompt. It obeys paid use and limits and is counted. For a paid provider the confirmation says it costs money.
- Adding a paid model to the blog chain needs no MFA, as agreed. It runs only if a developer has granted that provider paid use, and the confirmation names each paid model that would start running.

## 7. Permissions

Three new permissions, in a new "AI" group, seed version 7:

| Permission | Holders | Allows |
| --- | --- | --- |
| `viewAi` | Developer, Super admin | Overview, Activity, History, provider status |
| `manageAi` | Developer, Super admin | Chains, models, effort, provider on/off, model limits, restore, blog AI on/off, saving and removing credentials without seeing them |
| `manageAiProviders` | Developer | Seeing credentials, paid use, provider limits, prices |

- `manageAi` and `manageAiProviders` are in `NEVER_GRANTABLE`, so no role edit can hand them out. `manageAiProviders` is also in `SUPER_ADMIN_EXCLUDED`.
- `manageChatbotTraining` leaves `SUPER_ADMIN_EXCLUDED`, as agreed.
- Managers and Editors get none of the three. A Manager sees only Chatbot in the AI group. An Editor sees nothing new.
- Error texts in Activity are classes such as `http_401`, never a provider's raw message. Super admins therefore see the same log as developers.

## 8. Data

One additive migration, approved by the owner on 2026-12-22: the six tables below and one nullable column, `stepUpAt`, on `user_sessions`.

| Table | Columns (main ones) | Kept |
| --- | --- | --- |
| `ai_config_versions` | `version` (unique), `config` JSON, `summary`, `reason` (save, restore, defaults), `authorId`, `authorEmail`, `authorRole`, `createdAt` | Latest 100 |
| `ai_credentials` | `providerId` (primary key), `sealed`, `hints` (last 4 characters per secret field), `updatedById`, `updatedAt` | Until deleted |
| `ai_provider_state` | `providerId` (primary key), `consecutiveFailures`, `lastOkAt`, `lastFailureAt`, `lastError`, `checkedAt`, `models` JSON, `modelsAt` | One row each |
| `ai_provider_incidents` | `providerId`, `startedAt`, `endedAt`, `lastError` | Closed ones 90 days |
| `ai_requests` | `requestId`, `purpose`, `providerId`, `model`, `effort`, `result`, `errorClass`, `ms`, `inputTokens`, `outputTokens`, `estimated`, `costMicros`, `createdAt` | 90 days |
| `ai_usage_daily` | primary key `day, providerId, model, purpose`; `requests`, `failures`, `inputTokens`, `outputTokens`, `costMicros`, `unpriced`, `ms` | 2 years |

- **The newest `ai_config_versions` row is the current configuration.** There is no second copy to drift from. A save inserts `version + 1`; the unique constraint makes the second of two simultaneous saves fail with "Someone else changed this. Review their change first."
- The configuration is sparse: a value nobody has set is absent, and the environment's value or built-in default applies. It holds chains, purpose choices, provider switches, paid use, limits, prices, prompt-training permissions, and the blog AI and chatbot switches.
- Money is stored as whole millionths of a US dollar. Days are UTC, like the existing usage tables, and the screens say so.
- Audit rows for a configuration change hold the version number and the changed paths. The full difference is in History.
- Backups: the six tables become one restore group, "AI setup". Sealed credentials in a backup open only with the key they were sealed with.
- Pruning joins the existing `audit-prune` job.
- Local development and preview deployments that share the production database need the same `AI_CREDENTIALS_KEY`, or they use environment keys.

## 9. Limits and usage

- Each provider and each model can have daily and monthly limits for requests, tokens (input plus output) and estimated cost.
- A model's limit can't be set above its provider's. If the provider's limit is lowered later, the lower of the two applies, and both are shown.
- Cost limits need a known price. Without one, the cost field is disabled and points to the token limit.
- Limits are checked when the chain is resolved. Usage for the current day and month is read in one grouped query, only if any limit is set, and kept in memory for 15 seconds. Requests already running may go slightly over.
- If usage can't be read, paid providers with a limit are skipped and free ones continue.
- At 80% developers get one email per limit per period, sent by the monitors job. At 100% the chain moves to the next model.
- **Strict limits (#152).** A provider can also have a limit that cannot be passed, per minute, day, month or for all time. The largest possible use is reserved in one atomic step before the request, and corrected to the reported use afterwards. If it cannot be read or reserved, the request is not sent. A failed or timed-out request keeps its reservation.
- Voyage always has strict limits. Its first 200 million tokens per account are free, and its docs state no monthly reset, so the free allowance is treated as one-time ([pricing](https://docs.voyageai.com/docs/pricing), read 2026-12-22). By default it stops for good at 90% of that. A developer can change the limits up to the allowance, never remove them, and can enter tokens already used elsewhere on the account.
- Attempts, retries, live tests, cancelled attempts and images all count. An image counts as one request; its cost is known only if a price per image is set.
- Recording happens after the response. A failed write is logged and never fails the visitor's request.

Every cost is labelled "estimated". The provider's own invoice is the truth.

## 10. Monitoring

- **From real requests:** timeouts, network errors, 5xx, 401, 402, 403 and 404 count as failures. Rate limits (429) show as "Rate limited" but don't open an incident, because running out of a free quota is normal. Truncated, refused and invalid replies count in Activity only.
- **Scheduled:** the existing monitors job runs every 5 minutes. Once 30 minutes have passed since the last check, it calls each configured provider's free models list or key endpoint. It spends no tokens, runs beside the monitors with a 10-second cap, and refreshes the model lists.
- Three failures in a row open a Provider incident. The next success closes it.
- Developers are emailed only when a purpose has no working provider left, and once when it has one again.
- The other integration-health checks (email, media, IndexNow, Redis, database) run in the same job at the same pace. The settings screen shows the last result and its time. Three failures in a row send one email, and recovery sends one more **(my call)**.
- No new QStash schedule is needed.

## 11. Providers that may train on prompts

Each adapter states whether the provider's terms let it train on what we send: `no`, `may`, or `unknown`, with a link and the date it was read. `may` is blocked for chat unless a developer allows it for that provider.

**Finding that affects this rule.** In the interview, Mistral's free plan was the example. The terms of other free providers say similar things:

- Google says content sent on the unpaid Gemini quota is used to improve its products and may be read by human reviewers, and asks people not to send personal information. Enabling Cloud Billing on the project changes that. ([archived terms, 2025](https://ai.google.dev/gemini-api/terms-archive/terms_10_07_25))
- OpenRouter's free models can route to providers that may train on prompts, controlled by an account setting. ([OpenRouter](https://openrouter.ai/docs/guides/privacy/provider-logging))
- NVIDIA's free trial API reportedly allows it too. I found only a third-party reading of its terms. ([source](https://aliteq.com/nvidia-build-free-hosted-models.md))
- I found nothing either way for Groq and Cloudflare.

`unknown` is allowed for chat, with a note on the Providers page **(my call)**. The builder reads each provider's current terms before setting the value. Applied strictly, the rule would remove most of the chatbot's current free providers.

**Decided by the owner on 2026-12-22:** providers already answering chat keep doing so after the deploy, Overview shows a warning naming them, and a developer allows or blocks each one. A provider added later starts blocked.

## 12. Retiring the environment variables

| Today | After |
| --- | --- |
| `AI_PROVIDER_ORDER`, `_BLOG`, `_CHAT` | Chains |
| Every text and image `*_MODEL` | Models in Chains; image model on Providers |
| `AI_ALLOW_PAID`, `OPENROUTER_ALLOW_PAID_MODELS`, `OMNIROUTE_ALLOW_PAID`, `AI_CUSTOM_FREE` | Paid use, per provider |
| `ENABLE_BLOG_AI` | Switch on Blog writer |
| `ENABLE_CHATBOT`, and the two existing chatbot switches in Settings | One switch on Chatbot, Settings |

Each keeps working until its admin setting is first saved. From then on the saved one wins. Overview lists the variables that no longer do anything, so they can be removed from Vercel. The packages still read all of them, marked deprecated.

Paid use is per provider: granting it to Claude changes nothing for a provider with no saved value, which still follows the environment.

If a developer saves something unrelated first, such as a credential, paid use still comes from the environment. A paid provider allowed only by the environment keeps its last place; only a grant in the admin panel moves Claude to first.

## 13. Screens

New sidebar group "AI", after Audience. Existing components and `DESIGN.md` apply, and pages follow the layout and skeleton pattern of the current ones.

| Page | Address | Holds |
| --- | --- | --- |
| Overview | `/admin/ai` | Per purpose: who answers now and who is next. Requests, cost and failures for today and this month. Open incidents, limits above 80%, warnings and settings that need attention. |
| Providers | `/admin/ai/providers` | One row per provider: status, paid use, limits, health. Opens a detail page with credentials, models, prices, limits, live test. |
| Chains | `/admin/ai/chains` | Main, Blog, Chatbot. Reorder by drag or by buttons, add models, choose effort. Skipped entries stay visible with their reason. |
| Chatbot | `/admin/chatbot` | Moves here with the same addresses: Overview, Conversations, Training, and a new Settings page. |
| Blog writer | `/admin/ai/blog` | On/off, which chain it uses, writing guidance. |
| Activity | `/admin/ai/activity` | Requests, incidents, and analytics: usage against limits, daily and monthly averages, average tokens, cost and time per request, trends by provider, model and purpose. |
| History | `/admin/ai/history` | The latest 100 changes, who and when, compare two versions, restore. |

Chains, in outline:

```
Blog   ( ) Follow Main   ( ) Default   (•) Custom

 1  Claude            on, paid        ⋮  up  down
      1 Opus 5.6      effort medium
      2 Sonnet 5.6    effort medium     (claude-sonnet-5-6)
 2  Gemini            on, free        ⋮  up  down
      1 2.5 Flash     no effort setting
 3  Mistral           skipped: not configured

 A request tries: Opus 5.6, Sonnet 5.6, 2.5 Flash
                                     [ Review and save ]
```

- Moving out of Settings: the Chatbot and AI context sections, the AI rows of Integration health, and the chatbot switch in Feature flags. Their old anchors show a short link to the new place.
- Guidance: blog, SEO and shared text move to Blog writer and keep `manageSettings`. The chatbot's text moves to Chatbot, Settings with `manageChatbot`.
- Masked developers appear in History as super admins, as they do elsewhere.
- Charts have a table behind them. Every control works by keyboard, targets are at least 24 px, and reordering is announced.
- The broken conversation link (ROADMAP item A) is fixed in release 3, where the conversation view is designed.

### Restore

Compare shows the difference first. Providers no longer configured stay in the restored chain but are skipped. Paid use, provider limits, prices and prompt-training permissions are restored only by a developer; for a super admin they keep their current values, and the page says so. A restore is itself a new version, so it can be undone. "Restore defaults" clears chains and purpose choices only, never credentials.

## 14. Failure behaviour

| What fails | What happens |
| --- | --- |
| Database, when reading the configuration | The last configuration this instance read. If it has none, free providers from the environment. Never a paid one, even with `AI_ALLOW_PAID`, because a saved "off" can't be ruled out. |
| Redis | AI continues. Scheduled checks may run more often than planned. |
| Saved configuration doesn't match the schema | Treated like a failed read, and shown as an error on Overview. |
| Every entry skipped or failing | Same answer as today: the chatbot says it is unavailable, and writing tools show the reason. |
| Provider removes a model | 404, next entry; the model is marked "not offered now". |

## 15. Testing

- **ai-core unit tests:** resolver (precedence, every skip reason, paid never without a grant, environment-only results identical to today's), limits and periods, cost, sealing (wrong key, wrong provider, altered value, previous key), credential sets never mixed, Claude request and stop reasons with a fake `fetch`, group cooldowns, incident rules.
- **App tests:** each action refuses without its permission and without the MFA window; a super admin's restore leaves paid use and limits alone; simultaneous saves; no plaintext in audit rows, logs, snapshots or rendered pages (one test searches for a known fake key).
- **e2e, new spec only:** menu per role, unlock, save and reveal a fake credential, change a chain, compare and restore. Accessibility checks on the new pages.
- The migration runs on a throwaway local database only. No live Claude call is made unless the owner provides a key and says so.
- Before the pull request: a security review of the credential and MFA code.

## 16. Rollout

Built in this order, each part leaving the site working:

1. ai-core: engine changes, Claude SDK, catalogue, resolver, credentials, limits.
2. Migration, storage, recording. Usage counting starts here, with no visible change.
3. Permissions, MFA window, menu, Overview, Providers.
4. Chains, limits, Blog writer, Chatbot settings; sections leave Settings.
5. Activity, History, monitoring and emails.
6. Documentation, `docs/admin.md`, ADRs, changeset, version 2.1.0.

**The owner does:** before the deploy, set `AI_CREDENTIALS_KEY` in Vercel to a random value of 32 characters or more and keep a copy in a password manager (if it is lost, saved credentials must be entered again); after the deploy, check Overview and decide on the training warnings. The pull request is opened and merged only when the owner says so.

**Going back:** the previous deployment ignores the new tables and still reads the environment, so provider keys should stay in Vercel until the owner is satisfied. Removing them is optional.

## 17. Left to the builder

File layout, component names, the exact headroom and cache times, chart types, email wording, how the last integration result is stored, and how the sidebar marks `/admin/ai` against its sub-pages.
