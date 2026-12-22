---
"@sahan-sac/ai-core": patch
"@sahan-sac/blog-kit": patch
"@sahan-sac/chat-kit": patch
---

`looksLikeLeak` recognizes current key formats: Anthropic, OpenAI project keys, OpenRouter, Groq, NVIDIA, xAI, Perplexity, GitHub fine-grained and app tokens, npm, Resend, Brevo, Stripe live, AWS and PEM private keys. Chat replies and generated posts that contain one are refused, also when JSON escapes hide it in the raw reply. Placeholders such as `gsk_your_groq_api_key_here` pass.
