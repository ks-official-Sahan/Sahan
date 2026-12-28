# AI diff verification checklist: run before approving any AI-written change.

Last updated: 2026-12-27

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
- With coverage: `pnpm test:coverage`. It fails under 88% of lines, 88% of branches or 74% of functions, and writes `.tmp-e2e/lcov.info`; `node scripts/coverage-summary.mjs` prints it by folder. Only files that a unit test loads are counted: most of `lib/actions/*` and part of `lib/data/*` are covered by the e2e suite alone.
- A fixed bug gets a `*.regression.test.ts` next to the code. `lib/admin/admin-gate.regression.test.ts` fails when a Server Action or an `/api/admin` route does not check the caller first. `lib/security/rules.regression.test.ts` fails when a cron route has no secret check, a webhook does not verify its sender, another path skips the cross-site check, a public route reads a body without a limit, a shared form limit is counted before Turnstile, a screen uses `confirm`, `alert` or `prompt`, or a secret is compared with `===`.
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
- `--project=chromium` ignores the `global-settings`, `content`, `auth-flows`, `ai-admin`, `ai-chains`, `ai-history`, `ai-strict-limits`, `ai-writing`, `ai-topics`, `ai-topic-schedule` and `media-chain` specs (`playwright.config.ts`): they change shared state, so they run alone. Use `--no-deps --project=global`.
- Touch targets: `e2e/a11y.spec.ts` asserts mobile targets are 24x24 px or spaced (WCAG 2.5.8). Run it when UI changes.
- `e2e:local` fails if `.tmp-e2e/server.log` has errors from the run. A green test alone is not enough.
- Route coverage: `pnpm e2e:coverage` fails when an app route (`page`/`route` file) is not requested by any spec. Run it when a route is added.
- Full suite: CI only (`.github/workflows/e2e.yml`).

`E2E_SUITE` picks a part of the suite. Each part is its own CI job, with its own server:

| `E2E_SUITE` | What it runs | Local command |
| --- | --- | --- |
| `functional` | every flow except accessibility, security probes and site-wide settings. CI runs it in two shards (`--project=chromium --shard=1/2`) | `E2E_SUITE=functional pnpm e2e:local` |
| `global` | the specs that change settings for the whole site, one at a time | `E2E_SUITE=global pnpm e2e:local` |
| `security` | attack probes: cross-site writes, the hidden admin, forged cookies and links, the unlock form, headers, cron secrets (`e2e/security.spec.ts`) | `E2E_SUITE=security pnpm e2e:local` |
| `a11y` | `a11y`, `keyboard-ux`, `responsive`. CI runs it in two shards | `E2E_SUITE=a11y pnpm e2e:local` |
| `performance` | the smoke checks, then page budgets (sizes, requests, first byte, largest paint, blocking time, layout shift, a slow phone, compression and caching) and load: two bursts, a flood of unknown addresses, a ramp to 100 visitors and a steady 3,000 requests (`e2e/performance.spec.ts`). Results go to the job summary | `E2E_SUITE=performance pnpm e2e:local` |
| `worst-case` | every page with long, missing, single and very many values (`e2e/worst-case.spec.ts`) | `pnpm e2e:worst` |
| `smoke` | read-only checks, safe on the live site: every public page, the first project and post, header navigation, feeds and text files, the content API, the form token, headers, the hidden admin, cron secrets (`e2e/smoke.spec.ts`) | `E2E_SUITE=smoke E2E_BASE_URL=<site> pnpm e2e` |
| `browsers` | the smoke checks again in Firefox, WebKit and as two phones (Pixel 7, iPhone 15). Firefox and WebKit do not install on macOS 13: CI runs them | `E2E_SUITE=browsers pnpm e2e:local -- --project=phone-chrome` |
| `visual` | a picture of nine public pages at desktop and phone width against the last accepted one (`e2e/visual.spec.ts`). Pictures live in `.tmp-e2e/visual`, not in git | `E2E_SUITE=visual pnpm e2e:local -- --update-snapshots`, change the code, then without the flag |
| `chaos` | the database goes away under the running site and comes back (`e2e/chaos.spec.ts`). Needs the Docker database | `E2E_SUITE=chaos pnpm e2e:local` |

Other checks outside Playwright's default run:

| Check | What it does | Command |
| --- | --- | --- |
| Content API contract | pins the fields and types of `/api/content/v1/*` (`e2e/content-contract.spec.ts`, in `functional`). A removed, renamed or retyped field fails; a new field must be added to the spec | `pnpm e2e:local -- content-contract` |
| Fuzz | seeded random input for the sanitizer, callback URL, CSV cells, form token, SSRF guard and body reader (`lib/security/fuzz.test.ts`, in `pnpm test`) | `FUZZ_SEED=7 FUZZ_RUNS=20000 node --conditions=react-server --import tsx --test lib/security/fuzz.test.ts` |
| Migration rules | names sort by date; a destructive statement needs a `-- data-loss:` note; a new required column needs a default (`lib/db/migrations.regression.test.ts`). Applying every migration and the drift check stay in `pnpm e2e:local` | `pnpm test` |
| Mutation | breaks six security files one operator at a time and reports what no test notices (`scripts/mutation-check.mjs`). Floor 80% | `pnpm test:mutation` |
| Soak and stress | the same load for minutes, then rising load until it fails (`e2e/performance.spec.ts`) | `E2E_SUITE=performance E2E_SOAK_MINUTES=20 pnpm e2e:local -- --project=performance -g "soak\|stress"` |
| Lighthouse | accessibility, best practices and SEO at or above 95 on five pages (`scripts/lighthouse-check.mjs`) | `pnpm test:lighthouse http://localhost:3100` against `pnpm e2e:local -- --serve` |
| Secret scan | gitleaks over every commit, accepted findings in `.gitleaks.toml` | `docker run --rm -v "$PWD:/repo:ro" ghcr.io/gitleaks/gitleaks:v8.30.1 git /repo --redact -c /repo/.gitleaks.toml` |

A new page belongs in the route list of `e2e/worst-case.spec.ts`. A new public section that lists saved content uses `SectionEmpty` when the list is empty, and its title belongs in the `EMPTY` list of the same file. The local servers never call GitHub: `scripts/e2e-offline.mjs` answers for it.

## 4. Build

- `pnpm build` = `migrate-on-build.mjs`, `next build`, `qstash-schedules.mjs`. Run only when config, routes, Prisma schema, or build scripts change.

## 5. Review gates (AGENTS.md / CLAUDE.md)

Check each in the diff with file and line. Any miss blocks approval.

1. **Auth first.** Server Actions in `lib/actions/*` call `authorizeAction` before any logic. Example: `lib/actions/account.ts`. `lib/admin/admin-gate.regression.test.ts` checks this; a new public action file must be added to its list on purpose.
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

- `ci.yml`: "Unit & regression tests" (`test:coverage`, with a table by folder in the job summary). "Lint, Type Check & Build" (lint, type check, `verify:packages`, example apps, build). "Package runtime compatibility (Node 20/22)".
- `e2e.yml`: ten jobs at the same time (functional in two shards, site-wide settings, accessibility in two shards, security probes, smoke and performance, other browsers and phones, database outage, worst case). The first functional shard also runs the route-coverage check. "End-to-end (Playwright, Neon)" (skipped without `NEON_API_KEY`; runs `pnpm e2e`).
- `security.yml`: "Dependency audit" (`pnpm audit --prod --audit-level=high`), CodeQL (`javascript-typescript`, `actions`) and "Secret scan" (gitleaks, every commit), on each push and pull request and every Monday.
- `visual.yml`: "Visual regression". A push to the default branch takes the accepted pictures (kept in the Actions cache); a pull request compares against them, and fails when the cache has none (GitHub removes a cache unused for 7 days): run the workflow by hand on the default branch, then re-run the job. A wanted change fails once: read the difference in the report artifact, then merge.
- `deep.yml`: weekly and by hand, never on a push. Lighthouse, an OWASP ZAP baseline scan (`.zap/rules.tsv`), 20 minutes of soak plus stress, and the mutation check.
- `smoke.yml`: the smoke checks against the live site after each production deployment, every six hours, or by hand.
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
