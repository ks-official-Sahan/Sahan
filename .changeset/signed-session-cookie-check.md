---
"@sahan-sac/auth-kit": patch
---

`createSessionCookieCheck` from `./engines/better-auth/cookie` now checks the cookie's signature when it gets `secret`. Before, any value under the session cookie's name passed the proxy's optimistic check, so a made-up cookie reached the admin shell (the data access layer still refused it). Without `secret` the check stays presence only.
