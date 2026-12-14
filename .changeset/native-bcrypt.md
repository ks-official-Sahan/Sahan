---
"@sahan-sac/auth-kit": minor
---

Passwords hash with native `@node-rs/bcrypt` (now an optional dependency) and fall back to pure-JS `bcryptjs` where the native binary cannot load. Both write the same `$2b$` format at cost 12, so existing hashes keep verifying with no migration and either backend verifies the other's hashes. Native hashing runs on the libuv threadpool and no longer blocks the event loop (8 parallel cost-12 hashes: 2.6s with bcryptjs, 0.47s native). The fallback runs one hash at a time so the event loop keeps short gaps for other requests. `hashPassword` now rejects a cost outside 4-31 with a `RangeError`.
