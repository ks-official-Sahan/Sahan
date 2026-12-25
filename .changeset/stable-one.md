---
"@sahan-sac/ai-core": major
"@sahan-sac/blog-kit": major
"@sahan-sac/chat-kit": major
---

First stable release. No code change is needed when you come from 0.9.0: every import path, function and type of 0.9.0 is still there and works the same.

**To upgrade**

- Install all three together, for example `pnpm add @sahan-sac/ai-core@^1 @sahan-sac/blog-kit@^1 @sahan-sac/chat-kit@^1`. A range such as `^0.9.0` does not pick up 1.0.0 by itself.
- Keep the three on the same version. blog-kit and chat-kit 1.x need ai-core 1.x.

**From now on**

- Semantic versioning applies: an import path, function or type is removed or changed only in a new major version.
- New functions, options and import paths arrive in minor versions.
