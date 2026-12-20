# Decisions log: why

Why the repo does things the way it does. Each entry cites a file. Read the cited file before reversing a decision.
Last updated: 2026-12-20

Format per entry: **Decision** / **Why** / **Alternatives rejected** (only when the source names one) / **Where**.

Design records: [`docs/plan/admin-cms-adr.md`](../plan/admin-cms-adr.md), [`docs/plan/redesign-ux-2026-12-adr.md`](../plan/redesign-ux-2026-12-adr.md), [`docs/plan/admin-cms-security-review.md`](../plan/admin-cms-security-review.md).

## Security and admin

**Admin routes answer `notFound()`, never 403.**
- Why: an unauthorized admin surface must never confirm it exists.
- Alternatives rejected: 403 (confirms the route exists).
- Where: `AGENTS.md` (rules section); `app/api/admin/uploads/sign/route.ts` lines 38-39.

**Every admin Server Action calls `authorizeAction(permission)` first.**
- Why: one gate before any logic; also blocks users who must change password or set up MFA.
- Where: `lib/actions/guard.ts` (`authorizeAction`); `AGENTS.md`.

**Audit row written inside the same transaction as the mutation.**
- Why: a rolled-back mutation leaves no audit row; a saved audit row always pairs with a real change.
- Where: `lib/actions/works.ts` `publishProjectAction` (`withTx` plus `audit(..., tx)`); `AGENTS.md`.

**Constant-time secret comparison via SHA-256 then `timingSafeEqual`.**
- Why: hashing both sides first means length never leaks.
- Alternatives rejected: manual loop, `===` (both banned by `AGENTS.md`).
- Where: `packages/auth-kit/src/login-unlock.ts` `constantTimeEqual`; import from `@sahan-sac/auth-kit/login-unlock`.

**Origin check lives in shared `proxy.ts`, not per route.**
- Why: one place covers every unsafe-method `/api/*` route; new public routes are covered by default. Machine callers (`/api/cron/*`, `/api/webhooks/*`) are exempt and verify their own credential.
- Alternatives rejected: route-local checks (kept only where a route needs more, e.g. `app/api/contact/route.ts` also checks origin locally).
- Where: `AGENTS.md`; `app/api/collect/route.ts` lines 14-15; `docs/plan/admin-cms-adr.md` section 4.5.

**`proxy.ts` does no database work and reads cookies only.**
- Why: the proxy runs on every matched request; optimistic checks stay cheap.
- Where: `docs/plan/admin-cms-adr.md` section 4.5.

**Auth via Server Actions; `/api/auth/[...all]` returns bare 404.**
- Why: no Better Auth HTTP endpoints are mounted; sign-in is a Server Action that calls the engine's server API.
- Alternatives rejected: mounting the engine's HTTP handler (implied by the 404 catch-all).
- Where: `app/api/auth/[...all]/route.ts` header comment; `lib/actions/auth.ts` `startSignIn`.

**Auth engine behind one wrapper (`lib/auth/engine.ts`), Better Auth today.**
- Why: switching engines is one import change; database tables stay the same.
- Alternatives rejected: next-auth (kept as a switchable alternative, `packages/auth-kit/src/next-auth-engine.ts`).
- Where: `lib/auth/engine.ts` header comment.

**Sign-in checks Turnstile, then the hidden-login unlock, before the password.**
- Why: the unlock verdict and its failure message reveal nothing about who holds the unlock cookie.
- Where: `lib/actions/auth.ts` `startSignIn` comments.

**Rich text sanitized on write and on read.**
- Why: a value already in the database is never trusted as pre-sanitized.
- Alternatives rejected: write-only sanitizing (rejected by the rule).
- Where: `lib/cms/rich-text.ts` `sanitizeRich`; `AGENTS.md`.

**Secrets validated at startup in production; `AUTH_SECRET` and `INTERNAL_SIGNING_SECRET` need 32 characters.**
- Why: weak or missing secrets must stop the server, not run silently. Build still passes without secrets.
- Alternatives rejected: warning only (warnings in development only).
- Where: `lib/env-rules.ts` `SECRET_RULES`; `instrumentation.ts`; `docs/plan/admin-cms-adr.md` D19.

## Public forms and consent

**Public forms: Turnstile plus rate limits, signed form token, Zod validation.**
- Why: bot and abuse protection on contact, feedback and privacy-request routes (`lib/security/turnstile.ts`).
- Where: `app/api/contact/route.ts` (limit, token, Turnstile, `createInquiry`); `app/api/feedback/route.ts`; `app/api/privacy-request/route.ts`; `lib/security/turnstile.ts`.

**Chat rate limit uses a signed HttpOnly visitor cookie when the client IP is unknown.**
- Why: without IP, a visitor could open unlimited sessions by rotating `sessionId`.
- Alternatives rejected: a dedicated `chat:anon` bucket (needs an edit to an off-limits file).
- Where: `app/api/chat/route.ts` lines 101-112.

**Privacy requests stored as Inquiry with source `privacy-request`.**
- Why: not stated in source. Effect: requests appear in Leads.
- Where: `lib/privacy/schema.ts` line 4; `lib/inquiries/service.ts` (source union).

**Consent cookie set by the server as well as by script.**
- Why: Safari caps script-written cookies at 7 days; the server header keeps the full lifetime.
- Where: `components/site/consent/ConsentGate.tsx` lines 113-115; `app/api/consent/route.ts` header.

**Consent lifetimes: granted 365 days, denied 12 hours.**
- Why: not recorded in source; values only. Treat as a product choice and confirm with the owner before changing.
- Where: `lib/consent.ts` `CONSENT_MAX_AGE`.

**Vercel Analytics and Speed Insights render only after consent is granted.**
- Why: they set cookies; consent comes first.
- Where: `components/site/consent/ConsentGate.tsx` lines 134-139.

**In-house page-view analytics is cookieless and always on.**
- Why: no cookie, no storage; visitor hash resets daily so no cross-day identity.
- Where: `packages/analytics-kit/src/client.ts` line 1; `packages/analytics-kit/src/store.ts` line 16; `app/api/collect/route.ts`.

## Data and caching

**Data access via repositories and `withTx`; only `lib/data/prisma` knows the ORM.**
- Why: header states code outside `lib/data` uses repositories only.
- Where: `lib/data/index.ts` header; `lib/data/prisma/index.ts` `createRepos`.

**Cache Components off; `unstable_cache` with tags plus ISR `revalidate` as safety net, behind one wrapper.**
- Why: Cache Components would change rendering rules for the whole public site; one wrapper keeps a later move to `use cache` to one change.
- Alternatives rejected: enabling Cache Components now (ADR D3).
- Where: `docs/plan/admin-cms-adr.md` D3.

**Loader fallback: read the DB when configured; code defaults only when no DB or the read fails during build.**
- Why: a build with DB bakes real content; a stale good page beats a wrong default.
- Where: `docs/plan/admin-cms-adr.md` D4.

**Cache purge (Redis) runs before Next revalidation.**
- Why: a regeneration that starts in between could write the pre-purge value back into the data cache for a full window.
- Alternatives rejected: revalidate first (named as the failure mode).
- Where: `lib/cache/invalidate.ts` header comment.

**Public cache tags use stale-while-revalidate ("max"), not `{ expire: 0 }`.**
- Why: a database blip during regeneration never blanks the public site.
- Alternatives rejected: `{ expire: 0 }` (not used for public tags).
- Where: `lib/cache/invalidate.ts` header comment; `docs/plan/admin-cms-adr.md` section 5.1 and R16. Cache purge Redis calls time out after 1.5 s and fail over to memory.

## Operations

**Scheduled jobs run on Upstash QStash, not Vercel Cron.**
- Why: schedules live in code and sync on every build (`package.json` `build` runs `scripts/qstash-schedules.mjs`).
- Alternatives rejected: not named in source; `vercel.json` has no `crons`.
- Where: `scripts/qstash-schedules.mjs` header; `vercel.json`.

**Migrations run inside the production build, before the new code goes live.**
- Why: no separate CI migrate job exists; migrations are applied by the build script (`MIGRATE_ON_BUILD` controls it).
- Where: `scripts/migrate-on-build.mjs` header; `package.json` `build` script.

**Backups: one `REPEATABLE READ` snapshot per run; manifest written last.**
- Why: a change spanning two tables is in both or neither; an unfinished backup has no manifest and is ignored.
- Where: `docs/backups.md` "What a backup is".
