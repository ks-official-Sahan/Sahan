---
"@sahan-sac/blog-kit": patch
---

`ensureUniqueSlug` trims a trailing hyphen from a shortened stem before it adds the numeric suffix, so a long slug never gets a double hyphen.
