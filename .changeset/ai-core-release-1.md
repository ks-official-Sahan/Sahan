---
"@sahan-sac/ai-core": minor
"@sahan-sac/blog-kit": minor
"@sahan-sac/chat-kit": minor
---

Release 1 of the AI upgrade. `ai-core` adds package-visible exports and no removals:

- New subpath exports: `config`, `chain`, `catalog`, `catalog-merge`, `live-models`, `policy`, `credentials`, `seal`, `limits`, `strict-limits` and `incidents`. `realProviders(env, purpose)` and the existing exports keep their behaviour.
- Claude calls go through `@anthropic-ai/sdk` (pinned 1.23.0, SDK retries off). Effort, native JSON output and refusal handling apply to entries from the resolver.
- A second Claude key, `ANTHROPIC_API_KEY_2` (chain entry `anthropic-2`), always calls `https://api.anthropic.com`. It joins the default order only when set. Claude subscription tokens (`sk-ant-oat...`) are refused for both keys.
- Successful outcomes may carry `usage` and `servedModel`. Attempts carry model, effort and usage.
- `aiEnvSchema` gains `ANTHROPIC_API_KEY_2` and `VOYAGE_API_KEY`. `ENABLE_BLOG_AI` and `ENABLE_CHATBOT` are marked deprecated; a saved admin switch replaces them.

`blog-kit` and `chat-kit` accept an optional `reserve` dependency for strict limits. Callers that do not pass it are unchanged.
