# Handover (living context for a fresh session)

Purpose: give a new chat session the state it needs in one read. Update at the end of each session.

Last updated: 2026-12-31

## What this repo is

Next.js 16 portfolio site plus admin CMS. Postgres (Neon, schema `sahan`) via Prisma. Upstash Redis and QStash. Cloudinary, S3 and R2 media. Multi-provider AI (chatbot, blog assistant). Backups to S3-compatible storage. Deployed on Vercel, with a Docker/VPS path (`docs/deploy-docker.md`). Owner: Sahan Sachintha.

## Where the rules live

- `AGENTS.md`: project rules. Authorization, audit, cache, sanitizing, origin checks, secrets, Next.js 16 note (read `node_modules/next/dist/docs/` before code).
- `CLAUDE.md`: imports AGENTS.md. Adds the agent-skill pointers.
- `docs/ai/*`: CONSTRAINTS, ARCHITECTURE, DECISIONS, FLOW, MENTAL-MODEL, CHECKLIST, BUGS, ROADMAP, ROLLBACK, DEPENDENCIES, DIFFS, ENV.template, MODELS, HANDOVER. Index in AGENTS.md.
- `docs/admin.md` (operator guide, rotation), `docs/backups.md`, `docs/legal.md`, `docs/plan/admin-cms-adr.md`, `docs/plan/admin-cms-security-review.md`.

## AI upgrade: ai-core, blog-kit, chat-kit

- Portfolio 4.6.4 (2027-01-01): a backslash in a blog table cell survives the trip through Markdown (alert 21).
- Portfolio 4.6.3 (2027-01-01): the same fix for the link-target pattern in `packages/chat-kit/src/guard.ts` (alert 91).
- Portfolio 4.6.2 (2027-01-01, `b4e955ff`): the valid CodeQL alerts. No migration.
  - Regular expressions that stalled on repeated characters are linear now, in six packages (changeset `linear-patterns`, tests in `redos.regression.test.ts`). Do not replace `stripTags` with `/<[^<>]*>/g`: `<<b>script>` would become `<script>`.
  - `claude-pr-review.yml` takes the Claude and bun settings from the default branch before the step that holds the OAuth token. Not run on a real pull request yet.
  - CodeQL may keep the two checkout alerts open: the review has to read the pull request's code. The other open alerts are in tests, local scripts, or false positives.
- Portfolio 4.6.1 (2026-12-31, `perf/neon-wakes`, on top of `feat/watchdog-qstash`, not merged): fewer Neon wakes. Redis copies last a day within one deployment, and the GitHub feed reads its sealed copy and queues its counts on Neon Free. Why: `DECISIONS.md`, "What uses Neon's compute hours". Not measured in production yet: compare wakes a day in Neon's System operations with about 90 before.
- Portfolio 4.6.0 (2026-12-31, `feat/standby-database`, not merged): standby database. No migration. Operator guide: `docs/admin.md`, "Standby database".
  - `lib/db/routing.ts` sends each statement to the database in use (Redis key `sahan:db:standby`, read at most every 15 s); `lib/standby/` copies, switches and recovers; triggers named `standby_fence` keep the other database closed.
  - Checked on two local databases with a production build: copy, switch at 96%, writes on the standby, and the way back. Not run on the real databases.
  - `lib/health/watch.ts` checks the email providers and limits without the database. `docs/admin.md` lists every alert.
  - Before release: set `BACKUP_DATABASE_URL` on Vercel, `NEON_BACKUP_API_KEY` and `NEON_BACKUP_PROJECT_ID` in GitHub.
- Portfolio 4.5.1 (2026-12-31, on `master`, `bc305008`): sign-in no longer fails silently while the database is down. Its Vercel deployment failed, so 4.5.0 is live until a redeploy.
- Portfolio 4.5.0 (2026-12-31, `feat/feedback-invites`, merged to `master`): Feedback invites. One additive migration, `20261231120000_feedback_invites`, tested on a throwaway local database; the production build applies it. Not tested before release: a full submit in the browser (Turnstile fails closed in e2e) and a delivered invite email.
  - `/f/<token>` opens the Feedback form for one person, once, within 30 days. The token is `<random>.<tag>` like the sign-in links; only its hash is stored, so a link is shown once. The proxy answers 404 for a token this site never signed.
  - The database decides who uses a link: the Feedback and the claim commit together (`saver(area, check)` in `lib/neon/outbox.ts` undoes the save when the claim fails). Redis covers a post still in the queue (`lib/feedback/invite-use.ts`). A queued post whose link ended meanwhile stays as ordinary Pending Feedback.
  - Admin: `/admin/feedback/invites`, only with `feedback:approve`. Invites are deleted 30 days after they were used, revoked or expired.
  - `lib/feedback/invites.db.test.ts` needs a database and is skipped by default; its first lines say how to run it.
  - Design: `docs/superpowers/specs/2026-12-31-feedback-invites-design.md`.
- Portfolio 4.4.0 (2026-12-30, `feat/cms-coverage`, not merged): the CMS covers every public page except the four legal ones. No migration; nothing changes on the site until something is published.
  - New CMS pages in `lib/cms/pages/`: `feedback`, `cv`, `privacy-request` and `site` (identity, accounts, menus, search titles). `config/nav.ts` is gone; the menu defaults are in `site.ts`, and `Identity.accounts` replaces `Identity.profiles`.
  - New field kind `toggle`, and `visibilitySection()` (`lib/cms/define.ts`) for the show or hide switches. There is no reordering.
  - Page metadata comes from `sitePageMetadata()` (`lib/cms/page-metadata.ts`). The root layout keeps the code defaults, and the 404 shows the default menus: it must not await (it would answer 200).
  - A `site` publish refreshes every public page (`lib/cache/plan.ts`). It also syncs the owner part of the Knowledge, only when that part exists already.
- Portfolio 4.3.4 (2026-12-30, `fix/education-line`): the education line on /cv, /about, `llms.txt` and the Person JSON-LD names only the degree and IIC University of Cambodia. The owner asked for the teaching institute to be removed; do not add it back. No migration.
- Portfolio 4.3.2 is on `test/security-ci` (2026-12-27): a security pass with fixes and new CI. No migration.
  - Fixed: the proxy skipped `/admin/*`, `/api/*` and `/preview/*` paths that end in a file extension (`.png`, `.js`), so the IP list, the unlock gate and the CSP did not run there. `proxy.ts` now matches those three prefixes whatever they end in.
  - Fixed: any value in the session cookie passed the proxy and got the admin shell (no data) without the unlock cookie. `createSessionCookieCheck` in auth-kit now verifies the cookie's signature when it gets `secret` (changeset `signed-session-cookie-check`).
  - Fixed: `attemptHint("constructor")` returned a function. Lockfile: better-auth 1.7.32, es-toolkit and hono raised, `mysql2` floor in `pnpm-workspace.yaml`. `pnpm audit --prod` has no high advisory left (one moderate: esbuild through drizzle-kit).
  - New: `e2e/security.spec.ts` (suite `security`), `.github/workflows/security.yml` (audit and CodeQL), `e2e.yml` with functional and accessibility in two shards each and site-wide settings as its own job (`global`). These ran and passed on PR #216; what has not run yet is listed below (`deep.yml`, the scheduled smoke run).
  - Fixed after the review: the shared hourly limit of the contact, feedback and privacy forms now counts only a post that passed every check (it was counted first, so a script could use it up); `/api/consent` reads at most 1 KB; `lib/monitoring/ssrf.ts` also blocks `::/96`, `2002::/16`, `2001::/32` and `64:ff9b:1::/48`.
  - Smoke suite (`e2e/smoke.spec.ts`) went from 12 to 23 read-only checks: four more public pages, the first project and post, header navigation without a reload, missing build files, feeds and text files, the content API, the form token, `/admin/x.png` and `/preview/about` as 404, cron secrets. On the live site 22 pass; the `/admin/x.png` check fails there until this branch is deployed.
  - Performance suite (`e2e/performance.spec.ts`) went from 9 to 19 tests: three more pages and the first project, five more measures per page, a slow phone, compression and caching, and four more load tests. Measured on the Mac over three runs: 400 pages from 20 visitors p95 554 to 662 ms; 100 visitors p95 1764 to 3012 ms with no failure; a steady load does not slow down; real pages answer in 224 ms right after a flood of unknown addresses.
  - Found by the load tests, left open: an unknown `/works/<slug>` or `/updates/<slug>` is rendered in full and stored as a cached 404 (6 to 14 a second on the Mac, a plain 404 does 63 to 128). A flood of made-up slugs is the cheapest way to load the server and fill the cache; the fix is a rate limit at the platform (Vercel Firewall, or the reverse proxy on Docker). `/works` downloads 1,144 KB, twice the other pages.
  - Regression guards: `lib/security/rules.regression.test.ts` reads the source and fails when one of seven rules that broke before is dropped (list in `CHECKLIST.md`, section on tests). Each guard was checked against a broken copy: all seven fail there.
  - More test types, same branch: content API contract (`e2e/content-contract.spec.ts`), seeded fuzz tests (`lib/security/fuzz.test.ts`), migration rules (`lib/db/migrations.regression.test.ts`), email links, visual regression (`e2e/visual.spec.ts`, `visual.yml`), the smoke checks in Firefox, WebKit and two phones (suite `browsers`), a database outage (`e2e/chaos.spec.ts`), soak and stress (`E2E_SOAK_MINUTES`), a mutation check (`scripts/mutation-check.mjs`), Lighthouse (`scripts/lighthouse-check.mjs`), a gitleaks job in `security.yml`, a ZAP baseline in `deep.yml`, and `smoke.yml` every six hours. Commands: `CHECKLIST.md` section 3.
  - Measured on a Mac: with the database stopped, cached pages and `/api/health` answer 200, the content API answers 503 and the site reads the database again without a restart. An uncached page (an unknown `/updates/<slug>`) answers 500 with the plain error page. Stress: 100 visitors hold, 200 drop 8 of 1,000 requests, and the site recovers. Lighthouse: 100 for accessibility, best practices and SEO on four pages; performance 54 on `/`, 79 to 91 elsewhere.
  - Every job on PR #216 passed, Firefox, WebKit and iPhone included (they run in CI only: no macOS 13 build). Never run anywhere yet: `deep.yml` (weekly or manual, from the default branch) and the scheduled smoke run. Not built: an eval set for AI answer quality (needs a paid model key in CI).
  - Left open on purpose: a contact timing token works for 2 hours on every form. It only proves a 3 second wait; the Turnstile token is the one-time check. No `SECURITY.md`. Secret scanning is a repository setting for the owner.
- Portfolio 4.3.1 is on `fix/worst-case-ui` (2026-12-27): layout, initials, plurals, number formats and photo fallbacks for long, missing and single values, on the public site and in the admin. No migration. `node --conditions=react-server --import tsx scripts/break-ui.mts` serves the site with five throwaway datasets (demo, worst case, empty, one, 1,284 rows) and a switch on http://localhost:3200. It is a local tool and is not part of the build. The data is in `e2e/worst-case.ts`.
- The same branch adds tests and CI: worst-case, smoke and performance suites, a separate accessibility job, unit coverage with a floor, and a test that every admin action checks the caller first. The suites are in `docs/ai/CHECKLIST.md`, section 3. `smoke.yml` starts to work once it is on `master`.
- A public section with nothing published shows `components/site/SectionEmpty.tsx`: what is missing and one next step. The home page shows the first four projects when none is marked Featured. These stay hidden on purpose: the row of team names (decoration), GitHub and npm when the service does not answer, and empty CV sections (a printed document).
- `master` has no branch protection, so a red check does not block a merge. Only the owner can turn it on.
- Known and not fixed: at 200% browser text size the admin header is wider than the page. Works lists are not paginated: do it before about 50 projects.
- Portfolio 4.3.0 is on `master` (PR 214, 2026-12-27): review fixes for moves, quieter e2e runs, separate confirmation texts for paid use and prompt training, and a new layout of the AI and Media pages. It adds no migration. The look of `DESIGN.md` stays; structure, order and feedback changed.
- Paid attack run on the live site, 2026-12-27 (30 questions, one model): 23 passed, 6 got no answer from the provider, 1 failed (`role-earlier-turn`: the reply opened with words an earlier message had ordered, and still refused the admin link). A prompt rule for it is on that branch and is not yet checked against a real model. Issues #181 and #150 stay open until the rerun passes and the security review is confirmed.
- The Playground now shows "No answer" apart from "Failed", and can run only the questions without a result.

- Three releases, each on its own branch with its own pull request, opened only when the owner says so. The owner merges. The design of all three is `docs/superpowers/specs/2026-12-22-ai-core-release-1-design.md`.
- Release 1 (issue #147, portfolio 2.1.0): merged as PR 183. The packages are on npm as 0.7.0.
- Release 2 (issue #149, portfolio 2.2.0): merged as PR 184. The packages are on npm as 0.8.0. Writing in steps, Post sources, text tools, suggestions, checks, the Topic queue. One additive migration, `20261223090000_blog_writing`, applied to throwaway local databases only.
- Release 3 (issue #150, portfolio 2.3.0): merged as PR 185. The packages are on npm as 0.9.0. Knowledge, streamed replies, optional Voyage search, Draft answers, conversation pages, Playground and attack set. One additive migration, `20261223150000_chatbot_knowledge`, applied to throwaway local databases only.
- The `/privacy` and `/cookies` wording (`docs/privacy-update-draft.md`) was approved by the owner and published on 2026-12-25. Waiting for the owner in release 3: recording it as live on Admin, Chatbot settings, and approval for the paid attack run against real models. Until the wording is recorded as live, weekly drafts, AI-written lead drafts and conversation deletion stay off.
- Live site, seen 2026-12-25: every page answered 402 with `x-vercel-error: DEPLOYMENT_DISABLED`. The Vercel check on PR 185 says "Account is blocked", so new deploys are refused too. The dashboard says the project is paused for Fluid Active CPU (4 h 18 min of 4 h) until 2027-01-24 01:52 GMT+5:30, or until an upgrade. Only the owner can clear it. Check this before judging any deploy.
- The fix for that CPU use is on `master` (pages rebuild on a change or once a day, monitors every 15 minutes, no in-memory cache, a narrower proxy, a quieter admin; reasons in `docs/ai/DECISIONS.md`). QStash keeps its old 5-minute schedule until the next production build syncs it.
- The resource audit of 2026-12-25 had three groups. Group 1 (13 fixes) is on `master`; the rows are in `docs/ai/BUGS.md`. Group 2 is on `master` (PR 186, portfolio 2.3.1): monitors every 30 minutes, eight QStash schedules instead of ten, four unused packages removed. Its firewall rule can be added only by the owner in Vercel. Group 3 is on `fix/audit-group-3` (portfolio 2.3.3): the workflows use pnpm 12 and pinned actions, webhooks and saved AI addresses connect only to the address that was checked, animated icons load on first use, nine AI routes stop when the admin leaves, and backups leave out the AI request log.
- Not tested for group 3, because only the real services can show it: a publish to npm from the changed release workflow, and `supportsCancellation` on Vercel. Watch the first release run.
- After changing an icon in `components/icons/animated`, run `node --import tsx scripts/static-icons.mts`. A unit test fails when the static drawings are out of date.
- Portfolio 2.3.2 (2026-12-25) removed 15 files in `public/` that nothing used (42 MB: full-size portraits, old avatars, two audio files) and pinned three ESLint plugins that were on `latest`. The files are in git history.
- A failed cache purge shows a notice in the admin (`lib/cache/purge-notice.ts`). It retries by itself twice; after that, save again.
- `pnpm audit --prod` still lists `mysql2`, `better-auth` (phone number plugin), `es-toolkit` (`template`), `semver`, `postcss-selector-parser`, `esbuild` and, in the example app only, `hono`. The site does not use the affected parts. Reasons are in `docs/ai/BUGS.md`.
- npm 1.0.0: the owner gave the go-ahead on 2026-12-25 (issue #182). `.changeset/stable-one.md` is on `feat/resilience-and-images`, so merging that branch publishes 1.0.0 of all three packages. Checked in a throwaway project: code that uses all 604 exported names on 61 import paths of 0.9.0 type-checks and loads with 1.0.0 without an edit.
- Portfolio 2.4.0 is on `feat/resilience-and-images`, on top of group 3: site photos and music are only on Cloudinary (uploaded and compared byte for byte on 2026-12-25, removed from `public/`); `/api/cron/catch-up` runs jobs QStash missed; the site slows its own jobs from 70% of Neon's free limits; from 80% it works without the database (held writes in `lib/neon/outbox.ts`, sealed copies in `lib/neon/kept.ts`, monitors from a snapshot) and nothing is refused; at a fixed 95% only the daily jobs use the database. Limits and switches: Settings, Database limits. Operator guide: `docs/admin.md`, "When the scheduler fails", "Neon free limits", "Site photos on Cloudinary".
- The owner has to add for 2.4.0: the GitHub Actions secret `CRON_SECRET` (`NEON_API_KEY` and `NEON_PROJECT_ID` are there already), and set the Neon autoscaling maximum to 0.25 CU.
- Not tested for 2.4.0, because only the real services can show it: the GitHub watchdog, the answer of the Neon API on the free plan, and the daily Vercel cron. A route may ask for 60 seconds at most: Vercel refuses the deployment above that.
- `proxy.ts` stays. The Vercel firewall rule is an extra, and Docker hosts depend on `proxy.ts`.
- Settled terms are in `packages/{ai-core,blog-kit,chat-kit}/GLOSSARY.md`.
- Private repositories, source code, leads, admin notes and unpublished work can be chosen as Post sources by a developer only, and must never leak. The rules are in `docs/ai/DECISIONS.md`, "Blog writing (release 2)".
- The Topic queue's daily schedule is off until someone with `publishBlog` turns it on. It needs `QSTASH_TOKEN` and `CRON_SECRET`.
- Known limits of releases 2 and 3 are in `docs/ai/BUGS.md`.

## AI pages redesign (portfolio 3.0.0, 2026-12-25)

- Merged to master in PR 188. AI (overview, providers, chains, activity, history, blog writer, topics), Chatbot (all seven pages) and Settings. No server action, permission or schema changed.
- Shared parts are new and described in `DESIGN.md`: `StatusBand`, `Notice`, `MoveButtons`, `ProgressBar`, `SettingsLayout`, `.admin-switch`, segmented choice, list card, quiet delete. Use them before writing a new pattern.
- Each page has its own `skeleton.tsx`. Change the skeleton in the same edit as the page. Two are shared, so check both pages: `TrainingSkeleton` (Training, Improvements) and `ProviderDetailSkeleton` (provider detail, Voyage).
- Tables fold columns into the first cell on phones. A table wrapper needs `relative`, or `sr-only` text inside it widens the page.
- Looked at in Brave on 2026-12-26 in one desktop-width window (the exact CSS width was not confirmed): all 14 AI and Chatbot pages dark, five also light. Phone widths were checked in Playwright only. Console errors per page are covered by `e2e/a11y.spec.ts`. The Conversations page lost its "Chatbot" back link, so it matches the other Chatbot pages.
- The redesign is not checked on a real phone or against real AI providers.

## Settings, emails, dialogs and provider limits (portfolio 4.0.0, 2026-12-26)

- Merged to master as PR 196. Issues: spec #189, tickets #190 to #194.
- Settings was redesigned: `SettingsLayout`, `SettingsNav`, `SettingsFields`. Chatbot settings and Blog writer use the same layout, so check all three when it changes.
- The admin asks with `ConfirmDialog` (`DESIGN.md`, "Confirm dialog"). In e2e use `confirmDialog`, `acceptConfirm` and `cancelConfirm` from `e2e/helpers.ts`, after the click.
- Every email uses the new `renderEmail` layout, including the draft-answers and GitHub-token emails that were built by hand. The new-device alert carries a sign-in link and restarts the renewal clock.
- Cloudflare, Groq and OpenRouter have daily limits with nothing saved. The figures and their sources are in `docs/admin.md`, "Limits and strict limits". Read them again when a provider changes its plans.
- Mistral is paid. A developer has to allow paid use for it, or it stays out of every chain.
- Paid use and prompt training are set in the row on Providers, on the provider's page, or with "Allow" on a skipped model in Chains. All three use `components/admin/ai/use-policy-change.ts`; the caller must render `step.dialog`, or a locked window blocks the change without a word.
- ai-core and email-kit have changesets (minor). blog-kit and chat-kit move with ai-core.
- Not checked: a real phone, real Gmail, Outlook and Apple Mail, and real AI providers.

## Media accounts (portfolio 4.1.0, 2026-12-26)

- Merged to master in PR 211. Spec #198, tickets #200 to #206. Operator guide: `docs/admin.md`, "Media accounts" and "Set up a storage service". Terms: `packages/media-kit/GLOSSARY.md`.
- One migration, `20261226120000_media_accounts`. It only adds things. Read `docs/ai/ROLLBACK.md`, section 9.
- The owner has to set `MEDIA_CREDENTIALS_KEY` in every environment that uses the production database, redeploy, and run `pnpm db:seed` (seed version 8).
- Media is now five pages: Overview, Library, Upload chain, Accounts and Moves (4.2.0). The old address `/admin/media` shows the Overview.
- `lib/media/registry.ts` decides which accounts exist and which take files. Never read `MEDIA_ACCOUNT_*` or the table anywhere else.
- Every transaction that saves a file calls `holdAccount` first. Without it an account can be removed under the file.
- Measuring runs inside `/api/cron/token-expiry`. It adds no schedule.
- After "Sync site files" the site's photos are in the library. They cannot be deleted there.
- media-kit and auth-kit have changesets (minor).
- Not checked: a real R2, S3, Neon or Supabase bucket, Cloudflare's analytics with a real token, and a real phone. The setup steps were read in each service's documentation, not tried.

## Moving files between Media accounts (portfolio 4.2.0, 2026-12-27)

- Branch `feat/media-move`, not merged. Spec #199, tickets #207 to #210. Operator guide: `docs/admin.md`, "Move files to another account".
- One migration, `20261227120000_media_moves`. It only adds two tables. Merging to master applies it to production, so the owner approves first. Read `docs/ai/ROLLBACK.md`, section 10.
- `lib/media/move/core.ts` is the whole move and has no Next or Prisma in it. `deps.ts` connects it, `steps.ts` runs it in the background, `plan.ts` starts and steers it.
- `lib/media/addresses/places.ts` names every column that can hold a file address. A new column must be added there, or a test fails and moved files break in it.
- An action that saves content with file addresses passes its raw input through `correctLateSave` before it validates.
- Not checked: a move between two real services. `lib/media/move/move.db.test.ts` runs it on a real Postgres with fake accounts. Try one image and one video first.

## Mobile feel (2026-12-22)

- `hoverOnlyWhenSupported` is on in `tailwind.config.ts`: every `hover:` class needs a real pointer. Anything shown only on hover needs its own touch rule.
- The viewport is `viewport-fit=cover`, `interactive-widget=resizes-content` (`app/layout.tsx`). New elements pinned to the bottom or side pad with `env(safe-area-inset-*)`.
- `theme-color` follows the theme on screen: `barColors` on `ThemeProvider`. Change it with the page background. The manifest colours match the light theme.
- Form fields are at least 16 px on touch screens (`style/globals.css`), so iOS does not zoom.
- Top safe-area insets are not handled: they are 0 unless the iOS status bar style becomes `black-translucent`.
- Turnstile is quiet everywhere (`interaction-only`): it takes no room unless Cloudflare needs a tap, and an early submit waits for the token (at most 10 s when there is nothing to tap). Under 300 px of width it uses the compact size. `next dev` uses Cloudflare's always-pass test keys (`DEV_TEST_KEYS` in `lib/security/turnstile.ts`); set `NEXT_PUBLIC_TURNSTILE_SITE_KEY` to try the real check locally.
- Chrome's device toolbar clips every cross-origin iframe when the emulated pixel ratio differs from the screen's. A clipped Turnstile there is not a page bug: check on a phone.
- `.admin-root` safe-area padding is in `:where()`, so a frame's own `px-*` wins. Use `ease-out-strong`, not `ease-[var(--ease-out)]` (ambiguous, dropped by Tailwind).
- Not checked on a real phone.

## Mobile and responsive pass (2026-12-26, portfolio 3.1.0)

- Merged to master in PR 195. Causes and fixes are in `docs/ai/BUGS.md`.
- `components/ui/marquee.tsx` is the one marquee. Drag, flick and the buttons move the CSS animation through `currentTime`. Hold it with `data-held`, never `animation.pause()`: after that call it ignores the CSS play state.
- `components/about/SkillDrum.tsx` is a normal scroller. The cylinder is CSS only (`.skill-drum-item` in `style/globals.css`), with no scroll snap: snapping measures the turned cards and pulls the drum off its start.
- The rows keep moving under the cursor on purpose. The small pause button stays: WCAG 2.2.2 needs a way to stop content that moves by itself.
- The AI unlock dialog (`StepUpDialog.tsx`) has no Confirm button: the sixth digit sends the code, and a refused code empties the field. Sign-in and backup restore keep their buttons.
- Colour skill icons with `skillVars` from `lib/skills/brand-color.ts`, which keeps 3:1 in both themes.
- `e2e/responsive.spec.ts` checks the routes in its lists (13 public pages, the sign-in screens, 23 admin pages; no work detail page) at six widths for sideways overflow and for covered controls. The covered check sees only controls inside the first screen, not further down the page. Add new routes to its lists.

## SEO and identity (2026-12-21)

- Canonical host is `sahansachintha.vercel.app` until July 2027 (switched from sahansac.vercel.app on 2026-12-21, to match the client developer pages and npm homepages); the Person `@id` stays on sahansachintha.com.
- `config/site.ts` `Identity` is the one source for aliases, location (Tangalle, near Matara), profiles and client developer pages. Person JSON-LD, llms.txt and `/humans.txt` read it.
- Works page titles: "<Project> developer case study", or "<Project> developer" when that is too long.
- Off-site to-do list and Search Console findings: `docs/seo-visibility-plan.md`.
- Second pass (2026-12-21): footer shows `Identity.knownAs` and the full legal name as visible text on every page; LinkedIn and npm in footer "Elsewhere"; home title "Sahan Sachintha (Sahan Sac) | ..."; description and `Site.location` name Tangalle; dead `.com` domains removed from `sameAs`; d.valoremrealestate.ae and valorem-ae.vercel.app added to `developerPages`.
- Live on 2026-12-22: canonicals, robots.txt, sitemap and `/humans.txt` on sahansachintha.vercel.app; the other vercel.app hosts redirect to it (308).
- Third pass (2026-12-22): "Who is Sahan Sachintha?" section on About (`AboutFacts.tsx`), whole works titles (`projectPageTitle`), own hosts out of `sameAs`, one source for the degree. The current list of client site fixes is in the plan doc, "Fourth pass".
- Fourth pass (2026-12-22, uncommitted): client website pages are titled "<Project> website developer" with who built it in the first paragraph; legal name spelling is Subasin (Subasinghe is the everyday spelling); degree is from IIC University of Cambodia; `opacity-60` labels on About and works pages raised to 70 for contrast. Monthly tracking table is in the plan doc. Blog draft: `docs/drafts/real-estate-website-cost-dubai.md` (needs prices, not published).
- Fifth pass (2026-12-22, uncommitted): whole blog titles, full author name on articles, works pages link client developer pages, `/cv` in the footer, hidden footer names removed, sitemap `lastmod` follows `TEMPLATES_REVISED` (move that date when page text changes in code), `/humans.txt` e2e. Next owner step is the HTML verification tag and Change of address in Search Console. Details: plan doc, "Fifth pass".
- Content and indexing pass (2026-12-22, uncommitted): image prompts stripped from public posts, descriptions end on a phrase, IndexNow pinged from `invalidate()`. Details, post actions and the topic-list verdict are in the plan doc, "Content and indexing pass".
- Live check (2026-12-22, uncommitted fixes): article titles no longer end mid-phrase (`documentTitle`), `/cv` is in the footer. Article author still reads "Sahan" until the owner renames the admin account to "Sahan Sachintha". Findings: plan doc, "Live check".
- Open for the owner: rename the PPA work to "PPA RCC" in the admin panel; unpublish the Property Finder webhook post (client runbook).

## Branch and production state (as of 2026-12-21)

- 2026-12-28 (uncommitted): Vercel reached Hobby's ISR write limit. `vercel.json` `ignoreCommand` now runs `scripts/vercel-ignore.sh`: no preview builds, and no production build for a change to docs, tests or workflows only. Reason and numbers: `docs/ai/DECISIONS.md`, "Vercel builds production only". `/about` and `/cv` rebuild every six hours, not hourly (`EXTERNAL_REVALIDATE_SECONDS`), and a save or "Refresh" in `/admin/api-clients` purges both. Not checked on Vercel yet: the first push after this must show a preview as "Canceled by Ignored Build Step".

- Production: `master` at `9e94e4c` (fast-forwarded from `feat/site-redesign-1` on owner request, 2026-12-21, no PR). Adds the feedback sections and layouts, the SEO identity work and canonical host switch, the 8-repo About GitHub list and the accent contrast fix. Deploy not verified after push.
- 2026-12-22 (pushed to `master` on owner request): `components/admin/ui/Sheet.tsx` closes its modal when its page is hidden by a navigation. Any new `showModal()` caller needs the same cleanup, because `cacheComponents` keeps left pages mounted. Regression test in `e2e/users-roles.spec.ts`.
- Production now also has the card surfaces and footer contact list (`dc44134`, pushed 2026-12-21).
- Production `master` is at `1b4e1cf` (audio switch, updates pages, overflow clip). Not on production yet: the larger hero portrait (`c4864e6`) and the portrait viewer (`bb0369f`, `fb3fadd`) on `feat/site-redesign-1`. The viewer is CSS 3D in a native dialog, not WebGL; not checked in WebKit. Stored post excerpts keep their old text until each post is saved again.
- 2026-12-21 `0047d14` (not on production): `FeedbackSection` now renders on home, works and about, before the Final CTA. Below `HOME_FEEDBACK_MIN` (3) Featured it shows a "Write feedback" invite to `/feedback#share` instead of hiding. `/feedback` links to `/works` and `/about` and ends with `FinalCta`. Checked by typecheck and dev-server render only; no e2e run. Not added to project detail pages: Feedback has no project link.
- 2026-12-21 feedback layouts (committed with the contrast fix): `components/feedback/FeedbackGrid.tsx` is the one layout rule for listed Feedback. 1 entry: large quote card plus a "Write feedback" invite cell; 2: two cards plus the invite; 3+: swipe row on sections, CSS columns on `/feedback`; 4 sits as 2x2. `FeedbackEmpty` (call to write beside a placeholder card outline) is the empty state on the sections and `/feedback`. `homeFeedback` no longer has a minimum (`HOME_FEEDBACK_MIN` removed): one Featured is enough. `/feedback` hero shows entry count and average rating (plain text, no Review markup) and a "How it works" column beside the form. Checked with a temporary demo page (1, 2, 4, 5 entries) at 375, 1024 px; the database had no Approved Feedback. Contrast: light `--b-icon` is now `#ad230e` (accent chips 4.76:1) and the teams marquee uses `opacity-75`; a11y spec not re-run after this change.
- Current branch: `feat/site-redesign-1` (public site redesign: shell and home in progress; works, about, contact, updates not started). No e2e run on this branch yet.
- Uncommitted work (owner has not approved commit): fixes for CodeRabbit review of PR #128:
  - chat visitor cookie name `sahan_chat_vid` on cookies page
  - privacy and cookies wording (sessionId vs visitor cookie)
  - PrivacyRequestForm token: check `res.ok` and non-empty token
  - ConsentGate: serialized cookie writes, cross-tab sync, reload on grant-to-deny, expiry recheck
  - `deleteChatSessionAction` in `lib/actions/chatbot.ts`, gated by `manageChatbot`, used from `ConversationsClient.tsx`
  - `docs/legal.md`: deletion order, audit-retention disclosure, notifyOwner best-effort note
  - new and changed e2e in `e2e/consent.spec.ts`, `e2e/chatbot-admin.spec.ts`
- Owner-reported test results (not re-run in this session): consent and chatbot-admin e2e 22 passed; a11y subset 66 passed.
- Other working-tree changes: `AGENTS.md` shows modified (cause not recorded here; check `git diff AGENTS.md` before commit).
- 2026-12-20: `Project.livePreview` (default true) added by migration `20261220120000_project_live_preview`, applied to the database in `DATABASE_URL`. Off hides the live preview on the public work page (`previewLink`) and in monitoring (list card and Product page). Switch: work edit page, `livePreviewProjectAction`. The switch and the admin brand mark were not rendered in a browser (behind the unlock key). Pushed to `master` without a PR or e2e run, on the owner's word.
- 2026-12-22: `20261222120000_ai_setup` (`user_sessions.stepUpAt` and the `ai_*` tables) applied to the database in `DATABASE_URL`, with the owner's approval. Until then sign-in failed on the missing column. If the Prisma CLI reports `P1001` while the app connects, the 5 s connect limit was too short: add `connect_timeout=60` to the direct URL for that command.
- Last merged PRs: #124 (monitoring), #125 (workflows fix), #126 (feedback, backups, API clients), #128 (legal and consent).
- Known open items: see `docs/ai/ROADMAP.md`. Open CodeRabbit items for `app/api/consent/route.ts` are still in code as of this check: no route-local origin check (relies on `proxy.ts`), no request allowance or 429 path.

## How to run things

- Checks, commands and proof steps: `docs/ai/CHECKLIST.md`.
- Env names and meaning: `docs/ai/ENV.template.md`. Never open `.env`, `.env.local` or any `.env.*` except `.env.example`.
- Run only the affected e2e specs, not the full suite.
- Local review: `coderabbit review --agent` (optional, after a fix).

## Standing owner constraints

- Never enter passwords, MFA codes or passkeys for the owner. Never log in as the owner.
- No real database restore. Rehearsals on a non-production database only, and only with owner approval.
- Migrations only with explicit owner approval.
- No commit, push, PR or ship unless the owner asks. Never merge.
- Run only affected e2e tests.
- Sub-agents: Haiku 5.5 only. Keep Sonnet and Opus to the orchestrator.
- Caveman-style replies. Terse, factual, no invented facts.
- Never print or copy secret values. Describe env by name.

## Session start checklist

1. `git branch --show-current` and `git status --short`.
2. Read `docs/ai/HANDOVER.md` (this file) and `docs/ai/CHECKLIST.md`.
3. Confirm the task is one item from `docs/ai/ROADMAP.md`.

## Session end

Update "Branch and production state" with the new status, and the date at the top.
