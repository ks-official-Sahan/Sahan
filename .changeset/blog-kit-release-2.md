---
"@sahan-sac/ai-core": minor
"@sahan-sac/blog-kit": minor
"@sahan-sac/chat-kit": minor
---

blog-kit writes long posts in steps, from Post sources a writer selects. Additive: existing calls keep working.

- `blog-kit/outline`, `blog-kit/outline-ai`: an Outline of a post, planned by a model and edited before anything is written.
- `blog-kit/sections`, `blog-kit/sections-ai`: write one section per request and place it in the post's body.
- `blog-kit/sources`: public Post sources from approved fields only, with one function for the preview and the request.
- `blog-kit/redact`: private Post sources with secrets and personal details removed, and a check for text that names them.
- `blog-kit/tools`: rewrite, expand, shorten, correct or change the tone of selected text.
- `blog-kit/suggestions`, `blog-kit/suggestion-html`: titles, internal links and image descriptions.
- `blog-kit/checks`: a check before publishing that uses no AI.
- `blog-kit/claims`: statements in a post that nothing supports, on request.
- `generateBlogPost` accepts Post sources, and one model can be chosen for one post, with the chain as its fallback.
