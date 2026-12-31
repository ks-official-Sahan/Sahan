# AI agent constraints: never-touch list

Strict rules for AI coding agents working in this repo. Read before any edit.
Last updated: 2026-12-20

Project rules live in [`AGENTS.md`](../../AGENTS.md) (section "Admin CMS, cache and security rules"). Design record: [`docs/plan/admin-cms-adr.md`](../plan/admin-cms-adr.md). Security review: [`docs/plan/admin-cms-security-review.md`](../plan/admin-cms-security-review.md).

## Files and paths

- NEVER edit the block in `AGENTS.md` between `<!-- BEGIN:claude rules -->` and `<!-- END:claude rules -->` (AGENTS.md lines 1-12). `next dev` regenerates it.
- NEVER edit `AGENTS.md` other than to add text outside generated markers, and only when the owner asks.
- NEVER edit `CLAUDE.md`.
- NEVER edit an applied file in `prisma/migrations/*`. Ten migration folders exist (through `20261219160000_feedback`). Add a new migration instead.
- NEVER commit `.env*` files. `.gitignore` covers `.env*.local` and `.env`; `.env.example` is the only env file meant for git.
- NEVER commit `.tmp-e2e/` (in `.gitignore`).
- NEVER commit `.playwright-mcp/`. It is NOT in `.gitignore` today: add it to the ignore list only when the owner asks, and never stage it.
- NEVER print, log, or paste secret values (`AUTH_SECRET`, `CRON_SECRET`, `INTERNAL_SIGNING_SECRET`, `TURNSTILE_SECRET`, DB URLs). Name the variable only. See [`ENV.template.md`](ENV.template.md) for names and purposes.
- NEVER edit `packages/auth-kit/src/cache/ratelimit.ts`. `app/api/chat/route.ts` (lines 100-112) says why: a dedicated `chat:anon` bucket would need an edit there. Use the existing buckets.

## Database and data

- NEVER run a real backup restore against the dev or prod database. Restore flow and its pre-restore safety backup: [`docs/backups.md`](../backups.md).
  - One exception, approved by the owner on 2026-12-31: `lib/standby/` replaces the contents of the database that is NOT in use with a copy of the one in use, also on the way back to the primary. Never point it at a database that takes writes, and never run `pnpm db:standby copy` or `switch` on real databases without asking.
- NEVER add or apply a migration without owner approval. Note: `scripts/migrate-on-build.mjs` runs `prisma migrate deploy` on every production build (see MENTAL-MODEL.md). Approval covers any new migration file.
- NEVER write raw SQL against prod to "fix" data. Use the admin paths or ask the owner.
- NEVER bypass `withTx` for a mutation that needs an audit row. See [DECISIONS.md](DECISIONS.md) on audit-in-transaction.
- NEVER store HTML without `sanitizeRich` on write AND read (`lib/cms/rich-text.ts`). Rule: [`AGENTS.md`](../../AGENTS.md).

## Dependencies and config

- NEVER add an npm dependency without owner approval. Approved list: [`DEPENDENCIES.md`](DEPENDENCIES.md).
- NEVER change the lockfile except through `pnpm install` for an approved dependency. Lockfile: `pnpm-lock.yaml`. Workspace: `pnpm-workspace.yaml` (root plus `packages/*` plus `examples/*`).
- NEVER relax `assertProductionEnv()` in `lib/env-rules.ts`, or the `instrumentation.ts` call that runs it. It refuses production start with missing or short `AUTH_SECRET`, or with `EMAIL_PROVIDER=capture`. Rule: [`AGENTS.md`](../../AGENTS.md).
- NEVER set `MIGRATE_ON_BUILD=false` to hide a failing migration. It is an escape hatch for the owner only.
- NEVER change `proxy.ts` origin or scanner rules to exempt a route, except the existing `/api/cron/*` and `/api/webhooks/*` machine paths.

## Security rules (summary, full text in AGENTS.md)

- NEVER ship an admin Server Action in `lib/actions/*` without `authorizeAction(permission)` as the first call.
- NEVER ship an `app/api/admin/*` route without `hasPermission(user, permission)`. On failure return `notFound()`, never 403.
- NEVER compare a secret or token with `===` or a manual loop. Use `constantTimeEqual`.
- NEVER read a secret inside a shared pure function. Pass it in as an argument.
- NEVER skip `invalidate(plan)` from `lib/cache/invalidate.ts` after a cache-affecting mutation.
- NEVER add a route-local origin check unless the shared one in `proxy.ts` cannot do the job.
- NEVER add a `/api/webhooks/*` route that reads the body before verifying the provider signature or token.
- NEVER expose an admin surface to an unauthenticated caller. A hidden admin route stays `notFound()`.
- NEVER trust a stored value as pre-sanitized.

## Public UI and legal copy

- NEVER change legal page wording (`app/(site)/privacy`, `cookies`, `terms`, `refunds`) without the owner. Data-request handling: [`docs/legal.md`](../legal.md).
- NEVER add a third-party script or tracker that runs before consent. Gate it on `choice === "granted"` as `ConsentGate.tsx` does.
- NEVER change the brand or design tokens without reading [`DESIGN.md`](../../DESIGN.md) and [`PRODUCT.md`](../../PRODUCT.md).

## Process

- NEVER commit or push unless the owner asks in that session.
- NEVER merge a PR. Merge is the owner's act.
- NEVER skip `pnpm typecheck` and the test script before a diff is proposed. Checklist: [`CHECKLIST.md`](CHECKLIST.md).
- NEVER call `git reset --hard`, `git push --force`, or `git checkout --` on files with uncommitted changes. Revert recipes: [`ROLLBACK.md`](ROLLBACK.md).
