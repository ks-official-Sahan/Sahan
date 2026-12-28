# Architecture map

High-level map of the stack, directories, data model and layers. Read before changing structure.
Last updated: 2026-12-26

Related: [`AGENTS.md`](../../AGENTS.md) (rules), [`docs/admin.md`](../admin.md) (operator guide), [`docs/plan/admin-cms-adr.md`](../plan/admin-cms-adr.md) (design record), [`GLOSSARY.md`](../../GLOSSARY.md), [`GLOSSARY-MAP.md`](../../GLOSSARY-MAP.md).

## Stack (from `package.json`)

| Part | Version |
|------|---------|
| Node | `24.x` (`engines`) |
| Package manager | pnpm (`pnpm-lock.yaml`, `pnpm-workspace.yaml`) |
| Next.js | `~16.5.1` |
| React | `~19.2.8` |
| Tailwind CSS | `^3.4.14` |
| Prisma / `@prisma/client` | `7.10.0` / `^7.10.0` (config: `prisma.config.ts`) |
| TanStack Query | `^5.103.2` (`lib/cache/react-query.tsx`) |
| Zod | `^4.6.5` |
| TypeScript | `^5.6.3` |
| Playwright | `~1.64.1` (`playwright.config.ts`, `e2e/`) |
| Auth engine | `better-auth` `^1.7.6`, wrapped by `@sahan-sac/auth-kit` |
| Rate limit / cache | `@upstash/ratelimit` `^2.1.0`, `@upstash/redis` `^1.38.4` |
| Email | `resend` `^6.28.1` (`packages/email-kit`) |
| Analytics | `@vercel/analytics` `^2.0.1` (behind consent) plus in-house `packages/analytics-kit` |

Key scripts: `build` runs migrate, photo resize, the photo upload to Cloudinary, `next build`, then QStash schedule sync. `typecheck` is `tsc --noEmit`. `test` runs `node --test "lib/**/*.test.ts"`. Full list: `package.json`.

## Top-level directory map

- `app/(site)/`: public pages (`(home)`, `about`, `contact`, `cookies`, `cv`, `feedback`, `privacy`, `refunds`, `terms`, `updates`, `works`, `preview`).
- `app/admin/(auth)/`: sign-in, confirm email, forgot and set password.
- `app/admin/(panel)/`: admin panel (`works`, `blog`, `leads`, `chatbot`, `media` (Overview, `library`, `chain`, `accounts`, `[id]`), `users`, `roles`, `settings`, `backups`, `audit`, `monitoring`, `webhooks`, `api-clients`, `trash`, `sessions`, `emails`, `content`, `feedback`, `account`, `ai`: Overview, `providers` (with `[id]` and `voyage`), `chains`, `activity`, `history`, `blog`, `topics`). Under `chatbot`: `conversations` (with `[sessionId]`), `training`, `knowledge`, `improvements`, `settings`, `playground`.
- `app/api/`: route handlers. `admin/*` (gated, includes `uploads/sign`), `auth/*` (see Auth), `chat`, `consent`, `contact` (+ `token`), `feedback`, `privacy-request`, `collect` (page views), `cron/*` (QStash-called; `cron/catch-up` by GitHub Actions, Vercel Cron and Docker), `webhooks/email/{brevo,resend}`.
- `components/`: `admin/`, `site/` (includes `site/consent/ConsentGate.tsx`, `site/chat/ChatWidget.tsx`), `legal/`, `ui/`, `about/`, `works/`, and others.
- `lib/`: server logic. `actions/` (Server Actions, all admin mutations), `data/` (repositories, see Data layer), `db/` (Prisma client), `admin/` (audit helper `lib/admin/audit.ts`, unlock, audit queries), `auth/`, `cache/`, `cms/`, `blog/`, `chatbot/`, `backup/`, `email/`, `inquiries/`, `privacy/`, `monitoring/`, `webhooks/`, `security/`, `settings/`, `env.ts`, `env-rules.ts`, `consent.ts`, `cron/` (what every scheduled route shares, and the catch-up of late jobs), `neon/` (the free-plan budget and its level; `rest.ts` says when a part must work without the database; `outbox.ts` holds writes sealed in Redis and saves them exactly once later; `kept.ts` keeps sealed copies for reads). Release 1 adds `ai/` (`runtime.ts` loads the saved setup for a purpose, `runtime-core.ts` is its pure part, `credentials/` opens saved keys, `admin/` holds the save and restore cores, `activity/` the request log and analytics, `strict/` the atomic reservations, `models/` the live model lists) and `health/` (scheduled checks, alert decisions, one health pass run beside the monitors job). Release 2 adds to `blog/`: `writing/` (Outline and sections, one claim per session), `sources/` (Post sources; `private-steps.ts` is the only way private text reaches a model), `checks/` (before publishing, and claims), `suggestions/`, and `topics/` (the Topic queue, its daily start and its QStash steps). Release 3 adds to `chatbot/`: `knowledge/` (the Knowledge table: originals, parts, sync in the transaction of each change, daily check), `voyage/` (`client.ts` is the only code that calls Voyage), `improve/` (redaction, weekly Draft answers, drafts from a lead), `find-parts.ts` (what the chatbot is told for one question), `open-conversation.ts` and `conversation-cookie.ts` (who may continue a conversation), `limits.ts`, `daily-limit.ts`, `privacy.ts` (the recorded wording that everything else waits for). Portfolio 4.1.0 adds to `media/`: `registry.ts` (panel accounts plus the Environment accounts as the fallback), `storage.ts` (reads them for a request), `upload-chain.ts` and `chains.ts` (which account a file goes to), `accounts/` (add, change, import, remove, reveal, and the connection test), `usage/` (measuring and figures), `hold.ts` (an account cannot be removed while a file is being saved), `csp-hosts.ts` and `host-copy.ts` (hosts for the admin content policy), `site-files.ts` (Sync site files) and `overview.ts`.
- `packages/`: workspace packages. `auth-kit` (authz, sessions, engines, rate-limit cache), `auth-kit-client`, `chat-kit`, `ai-core`, `analytics-kit`, `blog-kit`, `email-kit`, `media-kit`. Each has its own `package.json`. `ai-core` is pure: the resolver (`chain.ts`, `config.ts`), the catalogue and prices (`catalog.ts`), sealing (`seal.ts`), saved credentials (`credentials.ts`), limits and strict limits, provider incidents (`incidents.ts`). It has no database, Redis or Next.js. `blog-kit` holds the prompts, parsing and pure rules for writing in steps, Post sources, redaction, text tools, suggestions and checks; the app passes storage, permissions and its sanitizer in. `chat-kit` holds the prompt, the filter for replies, streaming by sentence, Knowledge parts and their choice, the attack set and the signed ids; the app passes storage, search and limits in. `media-kit` holds what a storage service needs (building an account from saved values, sealing, signing, bucket calls, measuring, caps); the app passes the database, the key and the permissions in.
- `prisma/`: `schema.prisma`, `migrations/`, seed and admin CLI scripts (`seed*.ts`, `admin-cli.ts`).
- `e2e/`: Playwright specs (for example `chatbot-admin.spec.ts`, `consent.spec.ts`).
- `scripts/`: `backup.ts`, `migrate-on-build.mjs`, `qstash-schedules.mjs`, `verify-package-artifacts.mjs`, `e2e-*.mjs`, `upload-assets.mjs` (`pnpm assets:upload`), `check-env-example.mts`, `deploy/`.
- `contents/`: default site content as TS objects (fallbacks, see `docs/plan/redesign-ux-2026-12-adr.md`).
- Root files: `proxy.ts` (request gate), `instrumentation.ts` (startup env check), `vercel.json` (`regions`, `git`, `deploymentEnabled`, `ignoreCommand` running `scripts/vercel-ignore.sh`, one daily cron for `/api/cron/catch-up`), `Dockerfile` and `compose.yaml` (container build).

## Prisma models (`prisma/schema.prisma`)

Names grouped by domain. Field-level detail lives in the schema.

- Identity and access: `User`, `Role`, `RolePermission`, `UserSession`, `AuthToken`, `MfaChallenge`, `MfaRecoveryCode`, `WebAuthnCredential`. Users, roles, sessions, MFA and passkeys.
- Audit and mail: `AuditLog`, `EmailDelivery`, `EmailDeliveryEvent`. Who changed what; outbound email status.
- Settings and CMS: `Setting`, `ContentBlock`, `Project`, `Experience`, `ServiceGroup`, `Service`, `SkillGroup`, `Skill`, `Post`, `PostRevision`, `PostSlugRedirect`, `BlogWritingSession`, `BlogWritingSection`, `BlogTopic`, `BlogTopicStart`, `MediaAsset`, `MediaUsage`, `MediaAccount`, `MediaUploadChain`. Site settings, editable content, blog with revisions and slug redirects, media with usage tracking. Migration `20261226120000_media_accounts`: `MediaAccount` holds one account (settings, sealed credentials, hints, caps, last test, last figures), `MediaUploadChain` one saved order per type, and `MediaAsset.origin` tells uploads from site files. An asset names its account in plain text, because it may be an Environment account. Backups include both tables, with the credentials still sealed. Migration `20261227120000_media_moves`: `MediaMove` is one move between two accounts and `MediaMoveItem` one file of it, with both addresses, so an old address saved late can be corrected.
- Leads, chat and feedback: `Inquiry`, `InquiryEmailEvent`, `ChatSession`, `ChatMessage`, `ChatTrainingEntry`, `KnowledgePart`, `TrainingSource`, `DraftAnswer`, `ChatTestQuestion`, `ChatDailyCount`, `Feedback`. Contact and privacy requests land in `Inquiry` (source `privacy-request` or `contact-form`); visitor feedback. Release 3 (migration `20261223150000_chatbot_knowledge`): `KnowledgePart` is the searchable public text with its optional Voyage vector, `TrainingSource` a person's choice to include or leave out an original, `DraftAnswer` a proposed answer waiting for a person, `ChatTestQuestion` a Playground question, `ChatDailyCount` the site-wide daily count. A `ChatMessage` reply also holds its Provider, model, sources, whether it was answered, the search used, its rating and when it was reviewed.
- Integrations and ops: `TrashItem`, `ApiClient`, `ApiClientUsage`, `WebhookEndpoint`, `WebhookDelivery`, `Product`, `Monitor`, `MonitorCheck`, `MonitorIncident`. Soft-delete bin, headless API clients and usage, outbound webhooks, product catalog, uptime monitors.
- AI setup (release 1, `ai_*` tables, migration `20261222120000_ai_setup`): `AiConfigVersion` (saved configuration; newest row is current), `AiCredential` (sealed provider keys, hints as last 4 characters), `AiProviderState` (failures, last OK, cached model list), `AiProviderIncident`, `AiRequest` (request log), `AiUsageDaily` (daily totals), `AiStrictCounter` (migration `20261222130000_ai_strict_limits`). Also `HealthState` (migration `20261222140000_health_state`: scheduled-check clock, integration and purpose alert state). `UserSession.stepUpAt` holds the MFA window. Database access is in `lib/data/prisma/ai-*.ts` and `health-state.ts`.

## Data layer

- `lib/data/index.ts` is the import surface: exports `repos`, `reposFor`, `withTx`, `authAdapter`, `isDbUnavailable`.
- `lib/data/*.ts` holds the repository interfaces per domain (`collections.ts`, `inquiries.ts`, `posts.ts`, `media.ts`, `audit.ts`, `users.ts`, `roles.ts`, `chat.ts`, `webhooks.ts`, and others), with `repos.ts` as the shared type.
- `lib/data/prisma/` is the implementation and the only code that knows Prisma. `createRepos(client)` in `lib/data/prisma/index.ts` builds the repository set for a client.
- `withTx(fn)` wraps `db.$transaction` and hands `fn` repositories bound to the transaction client (`createRepos(tx)`). Mutations and their audit rows go inside it.

## Auth

- Roles (`lib/auth/kit-config.ts`, `ROLES`): `DEVELOPER`, `SUPER_ADMIN`, `MANAGER`, `EDITOR`. Rank map `SYSTEM_ROLE_RANKS`: DEVELOPER 0, SUPER_ADMIN 5, MANAGER 10, EDITOR 20. `DEVELOPER` and `SUPER_ADMIN` are fixed in code; other roles come from the matrix in `RolePermission`.
- `packages/auth-kit`: shared authz (`src/authorize.ts`), sessions, MFA, passkeys, invite and login-unlock helpers, `engines/better-auth.ts` (active engine), `engines/next-auth.ts` (alternate; switch command in the `lib/auth/engine.ts` comment).
- `lib/auth/engine.ts`: the one place server code meets the engine (Better Auth). Actions and routes call its exports (`attemptSignIn`, `signOutAndRedirect`, `sessionSource`), not the engine package.
- `lib/auth/dal.ts`: data access layer for the session (`getOptionalUser`, `requireUser`, `getSessionStatus`).
- `lib/actions/guard.ts`: `authorizeAction(permission)` is the gate every admin Server Action calls first. Also blocks users who must change password or set up MFA.
- `app/api/auth/[...all]/route.ts`: returns bare 404 for every method. Sign-in is Server Actions, not HTTP endpoints.
- Full sign-in path: [FLOW.md](FLOW.md).

## Cache and invalidation

- `lib/cache/invalidate.ts` `invalidate(plan)`: first purges the Redis read-through layer (`cached.ts`), then calls `revalidateTag` and `revalidatePath`. Plans come from `lib/cache/plan.ts` (for example `forCollection("projects")`).
- Admin list pages need their own `revalidatePath` call; `invalidate` covers public paths and tags only (see `lib/actions/works.ts` `publishProjectAction`).
- Rate limits: `lib/cache/ratelimit.ts` `limit(bucket, key)`, built on `packages/auth-kit/src/cache/ratelimit.ts` (off limits, see CONSTRAINTS.md).
- Loader rule (ADR D4): DB read when configured, code default only when DB not configured or read fails during `next build`.

## proxy.ts

`proxy.ts` (Node runtime, next to `app/`) runs before routes. Order, per `docs/plan/admin-cms-adr.md` section 4.5: block scanner paths with bare 404; maintenance and admin allowlist gates (`locked()`, `shouldBlockAdminByAllowlist`); origin check on unsafe methods for `/admin` and `/api` (except machine paths `/api/cron/*` and `/api/webhooks/*`); CSP with per-request nonce; short-link redirects. It does no database work. For the admin content policy it reads the hosts of the panel's Media accounts from their Redis copy (`media.hosts`), which every account change and "Clear cache" write again.

## Related

- Request and data flows: [FLOW.md](FLOW.md).
- Why these choices: [DECISIONS.md](DECISIONS.md).
- Plain-English version: [MENTAL-MODEL.md](MENTAL-MODEL.md).
