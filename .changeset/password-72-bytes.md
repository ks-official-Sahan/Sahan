---
"@sahan-sac/auth-kit": minor
---

New passwords are capped at 72 bytes (`PASSWORD_MAX_BYTES`), the most bcrypt reads; a longer password had its tail ignored. `PASSWORD_MAX_LENGTH` stays 128 as the input cap, so sign-in with an older, longer password still works.
