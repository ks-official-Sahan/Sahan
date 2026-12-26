---
"@sahan-sac/ai-core": minor
---

Default limits just under each provider's free allowance, and Mistral as a paid provider.

- **Cloudflare Workers AI** stops at 9,500 neurons a UTC day unless you save another value (up to the free 10,000). Strict limits take `dailyNeurons`, `effectiveStrict` returns the default, and `strictWindows` marks its window with `unit: "neurons"`. Count that window with `neuronsFor(model, { input, output })`, not with tokens. If your app keeps strict-limit counters, handle this window before you upgrade.
- **Groq** (95 requests and 190,000 tokens a day for each model) and **OpenRouter** (47 requests a day over `:free` models) have a soft daily default in `checkLimits`. A saved daily limit replaces it for that measure. Read it with `defaultLimit(providerId)`.
- **Mistral** is now a paid provider, because its Free mode no longer includes API use. It joins a chain only when paid use is allowed. Default models: `mistral-large-4-0` for blog, `mistral-small-latest` for chat.
- A saved paid-use answer for **OpenRouter** now wins over `OPENROUTER_ALLOW_PAID_MODELS` in both directions. The variable applies only with no saved answer.
- `ceilingUse` also returns `input` and `output`.
