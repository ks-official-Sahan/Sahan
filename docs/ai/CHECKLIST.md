# AI diff verification checklist: run before approving any AI-written change.

Last updated: 2026-12-24

Sources: `package.json` scripts, `.github/workflows/*.yml`, `scripts/e2e-local.mjs`, `scripts/e2e-route-coverage.mjs`, `AGENTS.md`.

## 0. Rules

- Run only checks that touch changed files. Never run the whole e2e suite locally (CI does that).
- A check not run is not a pass. Write "not run" in the review.
- Do not approve with a failing, skipped, or unexplained check.

## 1. Static checks (repo root)

| Step | Command | Source |
| --- | --- | --- |
| Typecheck | `npx tsc --noEmit -p .` (same as `pnpm typecheck`) | `typecheck` script; CI "Type check" |
| Lint | `pnpm lint` (`eslint .`) | `lint` script; CI "Lint" |

## 2. Unit tests

- All: `pnpm test` = `node --conditions=react-server --import tsx --test "lib/**/*.test.ts"`.
- One file: `node --conditions=react-server --import tsx --test lib/<path>.test.ts`.
- Packages, only if `packages/*` changed: `pnpm --filter "./packages/<name>" run test`. CI runs this on Node 20 and 22.

## 3. E2E (Playwright), affected specs only

Start the served app once, in one shell:

```
pnpm e2e:local -- --serve
```

Per `scripts/e2e-local.mjs`: builds, serves on `E2E_PORT` (default `3100`), writes `.tmp-e2e/serve.env`, holds `.tmp-e2e/run.lock`, logs to `.tmp-e2e/server.log`. It also starts a stand-in chat model (`scripts/e2e-chat-model.mjs`, port `E2E_AI_PORT`), so chatbot specs run without a real Provider.

Attach a spec, in a second shell:

```
set -a; . .tmp-e2e/serve.env; set +a; pnpm exec playwright test <spec> --project=chromium
```

Rules:
- Pass only specs covering changed routes or components (example: `e2e/consent.spec.ts`).
- `--project=chromium` ignores the `global-settings`, `content`, `auth-flows`, `ai-admin`, `ai-chains`, `ai-history`, `ai-strict-limits`, `ai-writing`, `ai-topics` and `ai-topic-schedule` specs (`playwright.config.ts`): they change shared state, so they run alone. Use `--no-deps --project=global`.
- Touch targets: `e2e/a11y.spec.ts` asserts mobile targets are 24x24 px or spaced (WCAG 2.5.8). Run it when UI changes.
- `e2e:local` fails if `.tmp-e2e/server.log` has errors from the run. A green test alone is not enough.
- Route coverage: `pnpm e2e:coverage` fails when an app route (`page`/`route` file) is not requested by any spec. Run it when a route is added.
- Full suite: CI only (`.github/workflows/e2e.yml`).

## 4. Build

- `pnpm build` = `migrate-on-build.mjs`, `resize-photos.mjs`, `next build`, `qstash-schedules.mjs`. Run only when config, routes, Prisma schema, or build scripts change.

## 5. Review gates (AGENTS.md / CLAUDE.md)

Check each in the diff with file and line. Any miss blocks approval.

1. **Auth first.** Server Actions in `lib/actions/*` call `authorizeAction` before any logic. Example: `lib/actions/account.ts`. 24 of 30 action files reference it: confirm the other 6 are intentionally public.
2. **Admin routes.** `app/api/admin/*` calls `hasPermission(user, permission)`. On failure it answers 404, never 403: `notFound()` or a bare 404 `NextResponse` (as in `app/api/admin/chatbot/sessions/route.ts`).
3. **Audit in same transaction.** `audit()` sits inside `db.$transaction` with the mutation. Example: `lib/actions/works.ts` ("All audit and invalidate in the same transaction").
4. **Cache.** Cache-invalidating actions call `invalidate(plan)` (`lib/cache/invalidate.ts`). Admin list pages showing the changed row also call `revalidatePath`.
5. **Rich text.** Any HTML field runs `sanitizeRich` (`lib/cms/rich-text.ts`) on write and on read.
6. **Secrets.** Pass secrets as parameters. Compare secrets with `constantTimeEqual`. Import it from `@sahan-sac/auth-kit/login-unlock` (see `lib/admin/maintenance-bypass.ts`).
7. **Origin/CSRF.** Do not add route-local origin checks to public unsafe `/api/*` routes: `proxy.ts` covers them. Exempt: `/api/cron/*` (`CRON_SECRET`) and `/api/webhooks/*` (provider signature, verified before reading payload).
8. **Startup env.** `assertProductionEnv()` gates production (`AUTH_SECRET`, `EMAIL_PROVIDER=capture`). Do not relax it.
9. **Touch targets.** 24px minimum (section 3).
10. **Full attack pass.** A change to the chat prompt, the reply filter, the Knowledge or the chat models needs the whole attack set (Chatbot > Playground), with every question passed. It sends paid requests, so the owner approves the run.

## 6. CI jobs on a PR (names from workflows)

- `ci.yml`: "Lint, Type Check & Build" (lint, type check, tests, `verify:packages`, example apps, build). "Package runtime compatibility (Node 20/22)".
- `e2e.yml`: "End-to-end (Playwright, Docker)" (`pnpm e2e:coverage`, then `pnpm e2e:local`). "End-to-end (Playwright, Neon)" (skipped without `NEON_API_KEY`; runs `pnpm e2e`).
- `nextjs-cache.yml`: "Build and Cache Next.js" (`pnpm run build`, on pull requests).
- `docker.yml`: "Docker" (build, manifest/sign/scan with Trivy, VPS deploy job).
- `claude-pr-review.yml` ("Claude PR review"), `claude.yml` ("Claude").

Green CI does not replace sections 3 and 5.

## 7. Sign-off

- [ ] Changed files match the task. No out-of-scope edits.
- [ ] No new dependency (see `docs/ai/DEPENDENCIES.md`).
- [ ] Sections 1, 2, and affected part of 3 ran and passed. Output pasted into review.
- [ ] Section 5 gates checked with file:line for each.
- [ ] No secret values in diff, logs, or test output.
- [ ] Any schema change is a new forward-only migration (see `docs/ai/ROLLBACK.md`).
