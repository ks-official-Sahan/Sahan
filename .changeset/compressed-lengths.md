---
"@sahan-sac/media-kit": patch
---

`openObject` returns `bytes: null` for a compressed response, whose length is not the length of the unpacked body.
