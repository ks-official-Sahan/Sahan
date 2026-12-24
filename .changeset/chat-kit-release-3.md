---
"@sahan-sac/ai-core": minor
"@sahan-sac/blog-kit": minor
"@sahan-sac/chat-kit": minor
---

chat-kit streams replies and answers from searchable Knowledge. Additive: existing calls keep working.

- `chat-kit/stream`: `streamChat`, a reply sentence by sentence, each checked with everything before it.
- `chat-kit/parts`, `chat-kit/retrieve`: split public text into parts, choose those that fit a question, and name the sources a reply used.
- `chat-kit/attacks`: attack questions for your own models, judged by code.
- `chat-kit/guard`: `filterReply`, and `privateText` for text a reply must not copy. More secret formats are caught.
- `chat-kit/visitor-cookie`: signed reply ids, so only the visitor who got a reply can rate it.
- `ai-core`: `stream()` on the provider chain, with one strict-limit reservation for each request.
