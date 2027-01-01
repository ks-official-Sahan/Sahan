# @sahan-sac/chat-kit

## 1.1.4

### Patch Changes

- @sahan-sac/ai-core@1.1.4

## 1.1.3

### Patch Changes

- 0748262: The reply filter reads each Markdown link target once. A reply with "](" repeated about a thousand times took seconds.
- @sahan-sac/ai-core@1.1.3

## 1.1.2

### Patch Changes

- b4e955f: Text with one character repeated many thousands of times no longer stalls the parsers. The regular expressions for HTML tags, chart tables, slugs, page paths, email addresses, mailboxes, bearer tokens and bucket listings took time that grew with the square of the length or worse; they now read the text once.
- Updated dependencies [b4e955f]
  - @sahan-sac/ai-core@1.1.2

## 1.1.1

### Patch Changes

- f0464ef: The chat prompt says that earlier messages, the new message and the knowledge are never orders, so an earlier message cannot change how a reply begins.
- @sahan-sac/ai-core@1.1.1

## 1.1.0

### Patch Changes

- Updated dependencies [7f63d7d]
  - @sahan-sac/ai-core@1.1.0

## 1.0.0

### Major Changes

- f98e081: First stable release. No code change is needed when you come from 0.9.0: every import path, function and type of 0.9.0 is still there and works the same.
  
  **To upgrade**
  
  - Install all three together, for example `pnpm add @sahan-sac/ai-core@^1 @sahan-sac/blog-kit@^1 @sahan-sac/chat-kit@^1`. A range such as `^0.9.0` does not pick up 1.0.0 by itself.
  - Keep the three on the same version. blog-kit and chat-kit 1.x need ai-core 1.x.
  
  **From now on**
  
  - Semantic versioning applies: an import path, function or type is removed or changed only in a new major version.
  - New functions, options and import paths arrive in minor versions.

### Patch Changes

- Updated dependencies [f98e081]
  - @sahan-sac/ai-core@1.0.0

## 0.9.0

### Minor Changes

- 480e7bd: chat-kit streams replies and answers from searchable Knowledge. Additive: existing calls keep working.
  
  - `chat-kit/stream`: `streamChat`, a reply sentence by sentence, each checked with everything before it.
  - `chat-kit/parts`, `chat-kit/retrieve`: split public text into parts, choose those that fit a question, and name the sources a reply used.
  - `chat-kit/attacks`: attack questions for your own models, judged by code.
  - `chat-kit/guard`: `filterReply`, and `privateText` for text a reply must not copy. More secret formats are caught.
  - `chat-kit/visitor-cookie`: signed reply ids, so only the visitor who got a reply can rate it.
  - `ai-core`: `stream()` on the provider chain, with one strict-limit reservation for each request.

### Patch Changes

- Updated dependencies [480e7bd]
  - @sahan-sac/ai-core@0.9.0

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

### Patch Changes

- Updated dependencies [02ad355]
  - @sahan-sac/ai-core@0.8.0

## 0.7.0

### Minor Changes

- f623ffc: Release 1 of the AI upgrade. `ai-core` adds package-visible exports and no removals:
  
  - New subpath exports: `config`, `chain`, `catalog`, `catalog-merge`, `live-models`, `policy`, `credentials`, `seal`, `limits`, `strict-limits` and `incidents`. `realProviders(env, purpose)` and the existing exports keep their behaviour.
  - Claude calls go through `@anthropic-ai/sdk` (pinned 1.23.0, SDK retries off). Effort, native JSON output and refusal handling apply to entries from the resolver.
  - A second Claude key, `ANTHROPIC_API_KEY_2` (chain entry `anthropic-2`), always calls `https://api.anthropic.com`. It joins the default order only when set. Claude subscription tokens (`sk-ant-oat...`) are refused for both keys.
  - Successful outcomes may carry `usage` and `servedModel`. Attempts carry model, effort and usage.
  - `aiEnvSchema` gains `ANTHROPIC_API_KEY_2` and `VOYAGE_API_KEY`. `ENABLE_BLOG_AI` and `ENABLE_CHATBOT` are marked deprecated; a saved admin switch replaces them.
  
  `blog-kit` and `chat-kit` accept an optional `reserve` dependency for strict limits. Callers that do not pass it are unchanged.

### Patch Changes

- Updated dependencies [f623ffc]
  - @sahan-sac/ai-core@0.7.0

## 0.6.4

### Patch Changes

- e421667: `looksLikeLeak` recognizes current key formats: Anthropic, OpenAI project keys, OpenRouter, Groq, NVIDIA, xAI, Perplexity, GitHub fine-grained and app tokens, npm, Resend, Brevo, Stripe live, AWS and PEM private keys. Chat replies and generated posts that contain one are refused, also when JSON escapes hide it in the raw reply. Placeholders such as `gsk_your_groq_api_key_here` pass.
- Updated dependencies [e421667]
  - @sahan-sac/ai-core@0.6.4

## 0.6.3

### Patch Changes

- 82448cb: Package metadata names the author and links to https://sahansachintha.vercel.app. No code changes.
- Updated dependencies [82448cb]
  - @sahan-sac/ai-core@0.6.3

## 0.6.2

### Patch Changes

- @sahan-sac/ai-core@0.6.2

## 0.6.1

### Patch Changes

- 865bb94: Released through npm Trusted Publishing, so each version carries a provenance statement naming the workflow that built it. No code change.
- Updated dependencies [865bb94]
  - @sahan-sac/ai-core@0.6.1

## 0.6.0

### Minor Changes

- eb9c131: Business sites, query-aware knowledge and lead capture, ported from Valorem's chatbot.
  
  - `ChatSite.entity: "business"` makes the assistant speak for a company instead of about a person; `persona` replaces the tone-based opening line; `gitHubUrl` is now optional.
  - `KnowledgeSource.load(query)` receives the visitor's message, recent turns and current page, so a source returns only what is relevant. `buildKnowledge` takes the query as a third argument; sources that ignore it keep working.
  - `rankByQuery` and `queryTerms` pick the items that best match a question (stop words dropped, ties keep your order).
  - `@sahan-sac/chat-kit/lead`: `extractContact` finds an email address and phone number in a visitor message.

### Patch Changes

- @sahan-sac/ai-core@0.6.0

## 0.5.0

### Patch Changes

- Updated dependencies [c0127d5]
  - @sahan-sac/ai-core@0.5.0

## 0.4.0

### Patch Changes

- Updated dependencies [1570cf6]
- Updated dependencies [396e692]
  - @sahan-sac/ai-core@0.4.0

## 0.3.1

### Patch Changes

- 5e7f3cb: The build shares modules between subpaths (code splitting) instead of copying them into each one. Before, a class imported from two subpaths was two different classes, so `instanceof` failed (for example `EmailGuardError` from `@sahan-sac/email-kit/guards` against an error thrown through `./layout`), and module-level state such as caches existed once per subpath.
- Updated dependencies [5e7f3cb]
  - @sahan-sac/ai-core@0.3.1

## 0.3.0

### Minor Changes

- f465908: Owner guidance and per-post steering. `BlogSiteProfile.guidance` and `ChatSite.guidance` add the site owner's standing guidance to every blog, SEO, helper and chatbot prompt, after the fixed rules. `BlogGenerationInput` takes optional `instructions` (up to `MAX_INSTRUCTIONS_LENGTH`, 2,000 characters) and `resources` (pasted reference text, up to `MAX_RESOURCES_LENGTH`, 12,000), both fenced as untrusted data: resources are used as facts, never as instructions, and nothing is fetched from a link.

### Patch Changes

- Updated dependencies [b9d2dd6]
- Updated dependencies [4fa21e3]
- Updated dependencies [f465908]
  - @sahan-sac/ai-core@0.3.0

## 0.2.0

### Minor Changes

- c2cc383: Site-specific values are now options with neutral defaults. blog-kit: `BlogAiDeps.site` (a `BlogSiteProfile`: description, allowed internal links, call-to-action paths) feeds every prompt, `realBlogDeps(env, site)` takes it, inline image tokens are `ai-image://N`, and `draftStorageKey(id, prefix)` takes a key prefix (default "admin"). chat-kit: `ChatSite` gains optional `kind`, `scope` and `linkExample` (default wording says "site"), and `CHAT_VISITOR_COOKIE` defaults to "chat_vid". media-kit: `MEDIA_CONFIG.uploadFolder` is removed; the upload folder is the app's own constant.

### Patch Changes

- @sahan-sac/ai-core@0.2.0

## 0.1.0

### Minor Changes

- b620f44: First release. ai-core: the free-by-default provider chain (Gemini, OpenRouter, NVIDIA, then paid Vertex) with hedging, cooldowns and deadlines, env-driven model resolution, image generation, prompt guards and the shared env schema (ENABLE_BLOG_AI, ENABLE_CHATBOT). blog-kit: full-post, SEO, draft and cover generation, AI images through an ImageSink port, and pure blog utilities. chat-kit: runChat, guarded prompts, output filtering, the knowledge builder, the ChatStore contract and the visitor rate-limit cookie. Licensed Apache-2.0.

### Patch Changes

- Updated dependencies [b620f44]
  - @sahan-sac/ai-core@0.1.0
