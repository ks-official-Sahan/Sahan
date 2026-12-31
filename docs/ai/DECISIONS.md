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

**Cache Components on: pages are dynamic unless a loader says `use cache`, behind one wrapper.**
- Why: ADR D3 first kept them off and put every loader behind one wrapper, so the later move was one change. That move is done, and D3 is out of date.
- Where: `next.config.ts` (`cacheComponents`); `lib/cache/cached.ts`.

**An AI route that may be cancelled holds its run with `keepRunning`.**
- Why: with `supportsCancellation`, Vercel may end a function as soon as the admin leaves. The request log and strict limits must still be written.
- Not cancelled on purpose: `writing/section` (a closed page must not lose the section) and `topics/step` (a queue calls it).
- Where: `lib/ai/keep-running.ts`; `vercel.json`; `lib/ai/keep-running.test.ts`.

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
- Where: `lib/cache/invalidate.ts` header comment; `docs/plan/admin-cms-adr.md` section 5.1 and R16. A purge writes to Redis directly with a 1.5 s limit (`lib/cache/purge.ts`). When that fails it tries again after 5 s and 30 s, and the admin sees a notice.

## Operations

**Scheduled jobs run on Upstash QStash, not Vercel Cron.**
- Why: schedules live in code and sync on every build (`package.json` `build` runs `scripts/qstash-schedules.mjs`).
- Alternatives rejected: Vercel Cron alone (Hobby allows one run a day for each cron).
- Where: `scripts/qstash-schedules.mjs` header.

**A second route runs the jobs QStash missed, called from three places that do not need QStash.**
- Why: a QStash outage, a used-up limit or a suspended account stopped every job without a word. GitHub Actions calls each hour, Vercel Cron once a day, Docker each hour.
- A late job is found in Redis first and claimed in the database, so two callers never run the same one, and a check that finds nothing does not wake Neon.
- One call lasts 60 seconds at most, so it runs at least one late job, the longest waiting first, and answers `more` when the caller must call again. Vercel refuses a deployment with a higher `maxDuration` on this project.
- A failing job is tried twice when it fails fast, then waits until it is late again: hourly retries would use the compute the guard protects.
- Where: `lib/cron/catch-up.ts`, `lib/cron/route.ts`, `lib/cron/schedule.ts`; `.github/workflows/watchdog.yml`; `docs/admin.md`, "When the scheduler fails".

**From 80% of Neon's free limits the site works without the database; nothing is switched off.**
- Why: at 100 compute hours or 5 GB of transfer Neon stops the database for the rest of the period. The owner's rule (2026-12-25): no visitor, form or job may be cut off to prevent that. The usage is read by GitHub Actions, because the Neon key must not be on Vercel.
- How: writes are held in a sealed, ordered queue in Redis and saved exactly once by the next job that wakes the database (`lib/neon/outbox.ts`); reads use sealed copies (`lib/neon/kept.ts`, and `cached()` serves its last copy). Monitors run from a sealed snapshot and wake the database about every two hours. About 18 wakes a day, 0.36 compute hours.
- A fixed hold at 95% (no setting reaches it; "rest" is 94% at most) cuts nothing off either: the daily jobs run and save the queue, and monitors use the database once a day instead of every two hours. About 7 wakes a day, 0.14 compute hours, so 5% lasts longer than a period. Without Redis every part uses the database directly: the fallback of a fallback is never a refusal.
- Alternatives rejected: refusing with 503 and email-only forms (the first version; it cut visitors off); read replicas (they use the same 100 hours); reading the usage from the database (that wakes it); a second database for the queue (a new service to run for a few writes a day).
- Voyage search waits at rest: its vectors and strict limit are in the database, and a strict limit is never counted in two places. A provider with a strict limit is tried last.
- One exception to "Redis never decides who gets in" (ADR D7/D8), open for the owner: on Neon Free the GitHub feed API reads its client row from a sealed copy, for six hours at most (until 4.6.1: only near the limits, for an hour). Every change in /admin/api-clients drops the copy; a failed purge is tried again after 5 s and 30 s, and if those fail too, a removed client or an old key works for up to six hours. The request signature is still checked each time. Reading the database instead would wake it on every API call.
- Known limits: Neon's numbers can be an hour old; admin work and builds still use compute; a held entry appears in the admin up to two hours late; a non-strict AI usage limit can be passed by up to one day's use at rest; held writes cannot be opened after `INTERNAL_SIGNING_SECRET` changes.
- Where: `lib/neon/*`; `lib/cache/cached.ts`; `lib/monitoring/quiet.ts`; `lib/cron/route.ts`; `lib/inquiries/submit.ts`; `lib/ai/runtime.ts`; `components/admin/settings/DatabaseLimitsForm.tsx`.

**What uses Neon's compute hours is being awake, not the queries.**

- Seen in the Neon console on 2026-12-31: CPU near 0%, at most 11 pooled connections of 10,000, no waiting and no deadlocks, but about 90 wakes a day. Each wake is billed for at least five idle minutes.
- So copies in Redis live as long as the page within one deployment (`lib/cache/cached.ts`; five minutes before 4.6.1), and the GitHub feed, which other sites call about hourly, uses its sealed copy and the write queue at every level (`lib/neon/rest.ts`). Its usage counts reach the admin with the next full monitors pass, about two hours at most.
- The price: a change made straight in the database can take up to two days to show, unless something is saved or deployed. Changes made in the admin show at once, as before.
- No read replica: it spends the same project's 100 hours, is awake next to the main compute, and there is no load to take over.

**Site photos and music are only on Cloudinary, uploaded by hand with one command.**
- Why: the owner wants no copies in the repo. The build no longer resizes or uploads anything, which saves about 30 seconds on Vercel, and a deploy does not need the Cloudinary keys.
- Cost: no second copy when Cloudinary fails. The blurred preview stays then. The originals are in git history.
- Alternatives rejected: local copies as a fallback (the first version of 2.4.0); `next-cloudinary` (a dependency and browser script for what the loader does in a few lines); full addresses in the content (moving the account would change every row).
- Where: `scripts/upload-assets.mjs`, `lib/image-loader.mjs`, `components/site/Photo.tsx`, `next.config.ts` (redirects); `docs/admin.md`, "Site photos on Cloudinary".

**Preview builds skip the type check; production builds and CI keep it.**
- Why: it is the slowest step on Vercel (100 seconds on two cores), and CI checks the same commit. Production keeps it because `master` has no required checks.
- Where: `next.config.ts` (`typescript`), `tsconfig.build.json` (leaves out test files).

**Migrations run inside the production build, before the new code goes live.**
- Why: no separate CI migrate job exists; migrations are applied by the build script (`MIGRATE_ON_BUILD` controls it).
- Where: `scripts/migrate-on-build.mjs` header; `package.json` `build` script.

**Backups: one `REPEATABLE READ` snapshot per run; manifest written last.**
- Why: a change spanning two tables is in both or neither; an unfinished backup has no manifest and is ignored.
- Where: `docs/backups.md` "What a backup is".

## AI setup (release 1)

**Saved provider keys are sealed with their own key, `AI_CREDENTIALS_KEY`.**
- Why: `INTERNAL_SIGNING_SECRET` may be rotated at any time (ENV.template.md), and a rotation would destroy every saved key.
- Alternatives rejected: reuse `INTERNAL_SIGNING_SECRET` (named in the ADR).
- Where: `docs/plan/ai-credentials-adr.md`; `packages/ai-core/src/seal.ts` (AES-256-GCM, HKDF, provider id as additional data); `lib/env.ts`.

**Super admins may save a credential but never read one.**
- Why: a super admin who could read keys could copy them out. Only developers see hints, reveal or copy. A super admin's save always sends the whole set, so a changed address can never receive a stored key.
- Where: `lib/ai/credentials/core.ts` (`saveCredential`, `revealCredential`); `lib/actions/ai-credentials.ts` (`manageAi` for save and remove, `manageAiProviders` for reveal); design section 5.3.

**The unlock is a 30-minute window on the session row, with an authenticator app or a passkey.**
- Why: the window is stored on the session row, so signing out or revoking the session ends it. Emailed codes and recovery codes are refused because a mailbox alone should not read or change keys. Passkeys require user verification.
- Alternatives rejected: emailed codes (design section 6).
- Where: `packages/auth-kit/src/mfa/step-up.ts` (`STEP_UP_WINDOW_MS`); `lib/auth/step-up.ts`; `packages/auth-kit/src/webauthn/index.ts` (`stepUpOptions`, `userVerification: "required"`).

**The saved configuration is one versioned row set; the newest version is current.**
- Why: no second copy can drift from the first. Two saves at once conflict on the unique version, and the second is refused.
- Where: `prisma/migrations/20261222120000_ai_setup/migration.sql` (`ai_config_versions`, unique `version`); `lib/ai/admin/providers.ts`; `lib/ai/admin/chains.ts`.

**A restore is a new version and only restores what the actor may save.**
- Why: a super admin restoring an old version must not change paid use, provider limits, prices, prompt-training permissions or Voyage's switch. Unlisted keys count as developer-only.
- Where: `lib/ai/admin/history.ts` (`mergeRestore`, `superProviderField`); `offUntilAllowed` in `packages/ai-core/src/config.ts`.

**Strict limits reserve the largest possible use before a request, and fail closed.**
- Why: a request that cannot be counted must not be sent. Voyage's allowance is one-time, so it stops at 90% by default and has no monthly reset.
- Where: `lib/ai/strict/reserve.ts`; `packages/ai-core/src/strict-limits.ts` (`VOYAGE_FREE_TOKENS`, `VOYAGE_DEFAULT_TOTAL_TOKENS`).

**Free providers stop just under their free allowance with nothing saved (portfolio 4.0.0, issues #193 and #194).**
- Why: Cloudflare bills use above 10,000 neurons a day on a paid Workers plan, so its limit is strict and counted in neurons. Groq and OpenRouter only refuse, so theirs are soft: the chain moves on before the refusal. Gemini and NVIDIA publish no figure, so none was invented.
- A model with no known rate counts at Cloudflare's highest rate. Too early is safe, too late costs money.
- Where: `packages/ai-core/src/strict-limits.ts` (`neuronsFor`, `CLOUDFLARE_DEFAULT_DAILY_NEURONS`); `packages/ai-core/src/limits.ts` (`defaultLimit`); `lib/ai/strict/reserve.ts` (`neuronCounter`).

**The admin asks with its own dialog, not the browser's (portfolio 4.0.0, issues #190 and #191).**
- Why: browser dialogs cannot be styled, name the action or show which choice is destructive. One host in the panel layout keeps every call a single line.
- Where: `components/admin/ui/ConfirmDialog.tsx`; rules in `DESIGN.md`, "Confirm dialog".

**A provider incident opens at the third failure in a row, and a rate limit never counts.**
- Why: a used-up free quota (429) is normal. Timeouts, network errors, 5xx and 401, 402, 403, 404 mean the provider or its key is not working.
- Where: `packages/ai-core/src/incidents.ts` (`INCIDENT_AFTER`, `countsAsFailure`, `applyOutcome`); `lib/health/record.ts` (one transaction per provider); `lib/data/prisma/ai-incidents.ts` (row lock, `FOR UPDATE`).

**Scheduled checks call free endpoints only, every 30 minutes.**
- Why: a check that sends a prompt spends tokens. A list or key endpoint answers whether the key works.
- Alternatives rejected: a prompt per check (spends tokens; only the Check button sends one).
- Where: `lib/health/checks.ts` (`CHECK_EVERY_MS`, `CHECK_CAP_MS`); `scripts/qstash-schedules.mjs` (`/api/cron/monitors`, every 30 minutes).

**Vercel builds production only, and only when the site's own files changed.**
- Why: on 2026-12-28 the project reached Hobby's 200,000 ISR write units a month. Each deployment starts with an empty ISR cache and fills it again: about 3,000 units (8 KB each) for the 30 public pages, their share images and the admin shells. GitHub recorded 189 deployments from 2026-12-13 to 2026-12-28, 105 of them previews. Until 2026-12-25 every page also rebuilt every five minutes (next entry).
- Preview deployments are skipped: CI builds and tests each PR. A production build is skipped when the change since the last successful one touches only `docs/`, `e2e/`, `.github/`, `.changeset/` or `*.test.ts(x)`. Any doubt builds.
- A redeploy of the commit that is already live always builds: that is how a changed env var or secret (`CRON_SECRET`) takes effect. After a docs-only push the live commit is older than `master`: redeploy that live deployment from the Vercel dashboard, or push an empty change to a built file. Not confirmed on Vercel: that a dashboard redeploy runs the script at all, and with which previous SHA.
- To see a preview again, remove the first test in the script, or deploy by hand with the Vercel CLI.
- `/about` (about 100 units) and `/cv` (about 50) write when GitHub or npm data changed. Hourly, that was up to about 110,000 units a month; every six hours it is at most about 18,000. A save or "Refresh" in `/admin/api-clients` purges both pages at once (`lib/actions/api-clients.ts`); the GitHub stats and top repositories carry the `github:feed` tag for that.
- Page size: no single cause. `MaskIcon` keeps its fixed mask rules in `.mask-icon` (`style/globals.css`), which takes about 230 bytes off each of about 600 skill icons. The rest is Tailwind class text, the RSC payload and `Marquee`, which renders its content four times (`repeat`).
- The cost of a deployment grows with the content: with nine published posts a build measured 3,947 units, about 50 production deployments a month. A post's share image is about 66 units, a project's about 9.
- Where: `scripts/vercel-ignore.sh`; `vercel.json` (`ignoreCommand`); `lib/cache/cached.ts` (`EXTERNAL_REVALIDATE_SECONDS`).

**Public pages rebuild on a change, and otherwise once a day; the monitors job runs every 30 minutes.**
- Why: Vercel Hobby includes 4 hours of Active CPU a month. On 2026-12-25 the project used 4 h 18 min and was paused. Every page and share image rebuilt every five minutes because all of them read the active domain, and the monitors job ran 8,640 times a month.
- A page takes the shortest cache life of anything it reads, so one short life in shared code sets the pace of the whole site. `/about` and `/cv` rebuild every six hours (`EXTERNAL_REVALIDATE_SECONDS`; hourly until 2026-12-28, changed for the ISR write limit). A repository made private on GitHub leaves them within six hours, or at once with "Refresh" in `/admin/api-clients`, which says so when GitHub did not answer. A page built from the last good copy asks again every five minutes (`isLastGoodCopy`).
- Links in emails, copied links and QStash steps use `liveSiteUrl()` (at most five minutes old), so a dead domain is not sent out for a day.
- The monitors job records the active domain in Redis and purges the pages when it changes (`lib/site/page-origin.ts`). A change counts only when two probes agree, so one slow answer does not rebuild the site.
- `cacheMaxMemorySize: 0` (`next.config.ts`): Next's in-memory cache hears of a purge only on the instance that ran it. Another warm instance could rebuild a page from its old copy and keep that for a day. Every fill reads Redis, whose tag generations all instances share. The cost is one Redis round trip where a warm instance had a memory hit.
- Known limit: if Redis stays unreachable for about 35 s after a save, a page can be rebuilt from an old copy. The admin sees a notice; saving again fixes it. A change made straight in the database shows within two days.
- The proxy skips `robots.txt`, the sitemaps and the share images, so those stay available in maintenance mode. A hidden admin tab does not check its session; it checks when it is shown.
- The monitors job also publishes due posts, since a page no longer looks every five minutes. A post goes live at most 30 minutes after its time when that run succeeds. A failed publish is tried once more in the same run, then by the next one.
- Every 30 minutes, not 15, because of Neon: the free plan gives 100 compute hours a month and the database sleeps after five idle minutes. An estimate: 32 hours a month instead of 64. The price: an outage email comes after 30 to 60 minutes.
- The session check of an open admin tab stays at 30 seconds. A slower one saves nothing until it passes the five minutes Neon needs to sleep, and that is too long to leave a revoked session on screen.
- Where: `lib/cache/cached.ts` (`DEFAULT_REVALIDATE_SECONDS`); `lib/site-url.ts`; `next.config.ts`; `proxy.ts` (`matcher`, tested in `lib/proxy-matcher.test.ts`); `app/api/cron/monitors/route.ts`; `scripts/qstash-schedules.mjs`.

**Claude's second key always uses `https://api.anthropic.com`; subscription tokens are refused.**
- Why: `ANTHROPIC_BASE_URL` must never send the second key to another address. Anthropic's terms ask developers to use API keys, not subscription tokens.
- Where: `packages/ai-core/src/claude-keys.ts` (`CLAUDE_API_URL`, `refusedClaudeKey`); design section 4.3.

**Strict-limit counters are never restored from a backup.**
- Why: a restore must never lower a counter, or a limit could be passed again.
- Where: `lib/backup/admin-restore.ts` (`PRESERVED_TABLES`, with `ai_strict_counters`); `lib/backup/groups.ts` (AI setup group).

## Blog writing (release 2)

**A long post is written one section per request.**
- Why: the route stops after 60 seconds (`maxDuration`; this project's Vercel plan refuses more), and a post saved by section survives a closed page or a failed Provider.
- Alternatives rejected: one long stream (cut off by that limit, and everything is lost when it fails).
- Where: `lib/blog/writing/sections.ts`; `packages/blog-kit/src/sections-ai.ts` (`SECTION_BUDGET_MS`); `app/api/admin/ai/writing/section/route.ts`.

**The Post source preview and the request use the same function.**
- Why: a separate preview could differ from what is sent. A digest of the previewed text comes back with the request, and a difference refuses it.
- Where: `packages/blog-kit/src/sources.ts` (`buildSourcesText`, `sourcesDigest`); `lib/blog/sources/core.ts`.

**A source is copied field by field, never spread or serialised.**
- Why: a column added later must not reach a prompt by itself.
- Where: `packages/blog-kit/src/sources.ts`, `redact.ts`.

**Private Post sources are off unless a caller asks for them, and only a developer can.**
- Why: a private repository, lead, admin note or unpublished work must never leak. The role is read from the database on each request, the text is redacted and confirmed, Providers that may train on prompts are left out, and the audit row is written before anything is sent.
- Where: `lib/blog/sources/private-steps.ts`, `lib/blog/sources/core.ts` (`includePrivate`).

**The check before publishing warns and never blocks.**
- Why: a wrong finding or an unreachable site must not stop the owner from publishing.
- Where: `lib/blog/checks/run.ts`; `components/admin/blog/checks/`.

**The Topic queue never publishes, and runs as one QStash message per step.**
- Why: a person reads every post first. One message per step keeps each run inside the function limit. A test fails if the queue's code can reach publishing.
- Where: `lib/blog/topics/`; `lib/blog/topics/no-publish.test.ts`; `scripts/qstash-schedules.mjs`.

## Chatbot and Knowledge (release 3)

**The Knowledge is a table of public parts, written in the transaction that changes the original.**
- Why: an item that was unpublished must stop being quoted at once, and a search needs text that is already split and checked.
- Alternatives rejected: building the whole text for each question (it no longer fits a small model); a nightly copy only (stale for a day).
- Where: `lib/chatbot/knowledge/sync.ts`; `packages/chat-kit/src/parts.ts`. The daily check repairs what a hook missed.

**Private kinds do not exist in the Knowledge.**
- Why: the chatbot answers the public. A kind that has no name cannot be selected by mistake, by any role.
- Where: `KNOWLEDGE_KINDS` in `lib/data/knowledge.ts`; `lib/chatbot/knowledge/originals.ts`.

**A streamed reply is checked by sentence, together with everything before it.**
- Why: a secret or a copied instruction can span two sentences, and text that was shown cannot be taken back.
- Alternatives rejected: checking only the finished reply (the visitor would wait for all of it, or see text that is refused later).
- Where: `packages/chat-kit/src/stream.ts`, `guard.ts`.

**Text search always runs; Voyage is added in front of it.**
- Why: Voyage may be off, slow or at its strict limit, and the chatbot must still answer.
- Alternatives rejected: Voyage in a Chain (it writes no text); a vector extension in Postgres (a new dependency for a few hundred parts).
- Where: `lib/chatbot/find-parts.ts`, `lib/chatbot/voyage/search.ts`.

**The key, the permission and the limit of Voyage are checked inside the one function that calls it.**
- Why: no caller can skip them, so the free allowance cannot be passed by a new feature.
- Where: `embed` in `lib/chatbot/voyage/client.ts`.

**A browser proves with a signed cookie that it started a conversation.**
- Why: the conversation id comes from the client. Alone it would let anyone who learned one read or add to it.
- Where: `lib/chatbot/conversation-cookie.ts`, `lib/chatbot/open-conversation.ts`.

**A person approves every Draft answer, and a raw lead never becomes one.**
- Why: visitors write the questions, so an automatic loop would let them teach the chatbot. Leads are private messages.
- Where: `lib/chatbot/draft-answers.ts`, `lib/chatbot/improve/`.

**Weekly drafts, AI-written lead drafts and deletion wait for a recorded privacy wording.**
- Why: the visitor must be told first. A restore keeps the record as it is, so an old backup cannot switch a use on.
- Where: `lib/chatbot/privacy.ts`, `lib/chatbot/improve/switches.ts`, `lib/backup/admin-restore.ts`.

**The attack set is judged by code, not by a model.**
- Why: a model that judges can be talked into a pass.
- Where: `packages/chat-kit/src/attacks.ts`; run it on Chatbot > Playground.

**A saved answer on paid use or prompt training wins; the environment is only the default.**
- Why: the owner must be able to change it without a deploy. Only a developer can change it, with a fresh authenticator check.
- Limit: a paid OmniRoute route named in the environment still needs `OMNIROUTE_ALLOW_PAID` and `AI_ALLOW_PAID` in the Default chain.
- Where: `components/admin/ai/use-policy-change.ts`, `lib/actions/ai-policy.ts`, `packages/ai-core/src/adapters.ts`.

## Media accounts (portfolio 4.1.0)

**Accounts are saved in the panel, and the environment is only the fallback.**
- Why: adding storage must not need a deploy, and an account that failed its test must never stop uploads. A full panel account does not bring the environment back, because the owner chose where files go.
- Alternatives rejected: environment only (a deploy for every account, 10 for each service); copying the environment into the database by itself (credentials would move without anyone asking).
- Where: `lib/media/registry.ts`.

**Credentials are sealed with their own key, and only a developer can reveal one.**
- Why: a leak of the AI key must not open storage, and the other way round. The account id and the field are part of the seal, so a value cannot be moved to another account.
- Where: `packages/media-kit/src/seal.ts`, `lib/media/accounts/core.ts`.

**An account takes files only after a real test.**
- Why: a wrong CORS rule or a private bucket shows only when a file is written and read. The test writes, reads, asks as a browser, and deletes.
- Where: `lib/media/accounts/connection-test.ts`.

**A type's own Upload chain never falls back to the Main one.**
- Why: a person who gave videos their own accounts does not want them elsewhere without being told. The upload is refused with the reason.
- Where: `lib/media/upload-chain.ts`.

**An account that still holds files cannot be removed.**
- Why: nothing else could delete those files. The upload and the removal wait for each other, so no file is saved to an account that is going away.
- Where: `lib/media/hold.ts`, `lib/media/accounts/core.ts`.

**Figures from the service and figures from the database are shown apart.**
- Why: a service also counts files this site did not put there. A cap uses the larger one, and a figure nobody gave is "not available", never 0.
- Where: `lib/media/usage/`, `packages/media-kit/src/usage.ts`.

## Moving files between Media accounts (portfolio 4.2.0)

**The address changes in one transaction, only after the copy was read back.**
- Why: addresses are saved inside live content. A visitor must see the old file or the new one, never a missing one.
- Alternatives rejected: a redirect or proxy for every file (a request to the site for each image); changing addresses when a page is read (every reader would have to know about moves).
- Where: `lib/media/move/core.ts`, `lib/media/addresses/`.

**The old copy stays for 7 days and is checked once more before it is deleted.**
- Why: cached pages, open editors and an undo still need it.
- Where: `cleanUp` in `lib/media/move/core.ts`.

**Emptying a panel account makes it read-only in the same transaction that lists its files.**
- Why: a file uploaded during the move would be left behind, and the account could never be removed.
- Where: `startMove` in `lib/media/move/plan.ts`.
