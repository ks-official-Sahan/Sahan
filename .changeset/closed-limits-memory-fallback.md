---
"@sahan-sac/auth-kit": minor
---

A fail-closed rate limit now counts in memory, per instance, when its backend errors or times out, instead of refusing every request. An outage no longer locks out the right caller (unlock, sign-in), and the ceiling still holds. Results stay `degraded: true`; callers should decide on `ok` alone.
