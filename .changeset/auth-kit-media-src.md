---
"@sahan-sac/auth-kit": minor
---

`buildCsp` and `defineAuthKit`'s `csp` take `mediaHosts`, the hosts video and audio may play from (`media-src 'self' blob: ...`). With none given the policy is unchanged.
